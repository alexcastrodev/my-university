---
version: 1.0
updatedAt: 2026-12-23
title: "Testar o caminho do erro, fazendo cada chamada falhar"
summary: "Em 198 falhas reais, 92% das catastróficas vieram de um erro que o software detectou e tratou mal. Uma técnica de 10 linhas que faz cada chamada externa falhar, uma por vez, e achou um cliente cobrado sem pedido."
---
## Objective

A maioria dos testes confere o que acontece quando tudo dá certo. O código que roda quando algo falha é escrito com pressa, quase nunca é executado, e é chamado pela primeira vez em produção, no pior dia.

Em 2014, pesquisadores estudaram 198 falhas reais de Cassandra, HBase, HDFS, MapReduce e Redis. Das catastróficas, as que derrubaram tudo ou perderam dados, **92% vieram de erros que o software tinha detectado e tratou mal**. O erro não foi surpresa: havia um `catch`, e o `catch` estava errado.

Este conceito mostra uma técnica simples que acha esse tipo de bug: fazer cada chamada externa falhar, uma por vez.

## Use Cases

- **Código que muda mais de uma coisa**: reservar, cobrar, salvar.
- **Qualquer `catch`** que desfaz, tenta de novo ou ignora.
- **Chamadas pela rede**: banco, fila, outro serviço.
- **Depois de um incidente**, para garantir que aquela falha não volta.

## Deep Dive

### O que o estudo achou

| Das falhas catastróficas | |
|---|---|
| vieram do tratamento errado de um erro já sinalizado | 92% |
| teriam aparecido só de testar o código de tratamento de erro | 58% |
| tinham um engano trivial: um `catch` vazio, um amplo demais, ou um `TODO` | 35% |

E 77% de todas as falhas podiam ser reproduzidas com um teste de unidade. Você não precisa de um cluster para achá-las.

Os três enganos triviais, para procurar no seu código hoje:

1. **O `catch` vazio** ou que só registra no log, quando algo tinha que ser feito.
2. **O `catch (Exception e)` que derruba tudo**, e pega também um erro pequeno que ninguém previu.
3. **O `// TODO: tratar isso`** que foi para produção.

### Um exemplo que parece certo

```java
public void buy(String sku, int cents) {
    stock.reserve(sku);
    try {
        String id = payments.charge(cents);
        orders.save(sku, id);
    } catch (RuntimeException e) {
        stock.release(sku);
        throw e;
    }
}
```

Há um `try`, há compensação, a exceção sobe. Passa na revisão. O teste do caminho feliz passa, e um que faz o pagamento falhar também passa: o estoque é liberado.

### Fazendo cada chamada falhar

Em vez de pensar em quais falhas testar, teste **todas**. Um intermediário conta as chamadas às dependências, e lança na de número `n`:

```java
static class FailAt implements InvocationHandler {
    final Object target;
    final int failing;
    int calls;

    FailAt(Object target, int failing) { this.target = target; this.failing = failing; }

    public Object invoke(Object proxy, Method m, Object[] args) throws Throwable {
        if (++calls == failing) throw new IllegalStateException("injected at call " + calls + ": " + m.getName());
        return m.invoke(target, args);
    }
}
```

O JDK cria o proxy, sem biblioteca. Primeiro, uma execução sem falha conta quantas chamadas existem. Depois, há um teste para cada uma:

```java
static int run(World world, int failing) {
    var handler = new FailAt(world, failing);
    var p = Proxy.newProxyInstance(World.class.getClassLoader(), World.class.getInterfaces(), handler);
    try {
        new Checkout((Stock) p, (Payments) p, (Orders) p).buy("sku", 100);
    } catch (IllegalStateException expected) { }
    return handler.calls;
}

static IntStream everyCall() { return IntStream.rangeClosed(1, run(new World(), 0)); }

@ParameterizedTest
@MethodSource("everyCall")
void survives_a_failure_at_call(int n) {
    var world = new World();
    run(world, n);
    world.check();
}
```

`World` é uma implementação simples em memória das três interfaces, que conta o que aconteceu.

### O que conferir

Você não escreve um resultado esperado para cada falha. Escreve **o que sempre tem que ser verdade**, onde quer que quebre:

```java
void check() {
    assertEquals(saved, reserved, "stock reserved without an order");
    assertEquals(saved, charged, "customer charged without an order");
}
```

O caminho feliz tem 3 chamadas, então são 3 testes de falha. Os dois primeiros passaram. O terceiro:

```text
survives_a_failure_at_call[3]
customer charged without an order ==> expected: <0> but was: <1>
```

Se salvar o pedido falha, o estoque volta, e **o cliente fica cobrado sem pedido**. O `catch` desfez só uma das duas coisas. A correção:

```java
String id = payments.charge(cents);
try {
    orders.save(sku, id);
} catch (RuntimeException e) {
    payments.refund(id);
    throw e;
}
```

Com ela, todos passam. E quando alguém acrescentar uma quarta chamada ao método no mês que vem, o quarto teste aparece sozinho.

### E se o estorno falhar?

Essa técnica injeta **uma** falha por execução. Se salvar falha e o estorno também, o cliente continua cobrado, e nenhum teste acima mostra isso.

Nenhum `catch` resolve esse caso, porque o processo pode até ser desligado entre as duas linhas. A solução é outro desenho: registrar a intenção antes de cobrar, usar uma chave de idempotência no pagamento, e ter um job que termina o que ficou no meio. Veja `transactional-outbox-inbox-and-idempotent-consumers` e `outbox-pattern`. O teste serviu para mostrar onde o desenho acaba.

### Nem toda falha é uma exceção

A mais difícil é quando a chamada **funcionou e a resposta se perdeu**: o pagamento foi feito, e você recebeu um timeout. Para simular, lance *depois* de chamar o real:

```java
Object result = m.invoke(target, args);
if (++calls == failing) throw new IllegalStateException("answer lost");
return result;
```

Rodei contra a versão **corrigida**, e os três falharam:

| Resposta perdida | O que sobrou |
|---|---|
| `reserve` | estoque reservado sem pedido |
| `charge` | cliente cobrado, e o `catch` não tem o `id` para estornar |
| `save` | o pedido **existe**, e o estoque e o dinheiro foram devolvidos |

No último, foi a própria compensação que causou o dano. É a mesma conclusão de desenho, alcançada trocando a ordem de duas linhas.

## Trade-offs

- **Precisa de dependências atrás de interfaces.** Um código que cria a própria conexão não deixa você pôr nada no meio.
- **O número de testes cresce com as chamadas.** Em memória é rápido. Com um banco real, escolha os pontos importantes.
- **Não cobre concorrência.** Falhas que dependem da ordem de threads ou servidores precisam de outras ferramentas: veja `deterministic-simulation-testing`.
- **A cobertura de linhas engana aqui.** Executar o `catch` não basta: no exemplo ele rodou no terceiro teste, e estava errado. O que acha é a conferência.
- **Não é engenharia do caos.** Aquela testa o sistema inteiro, rodando, e acha configuração e infraestrutura. Esta roda em milissegundos, a cada commit. Comece por esta.

## Documentation Links

- [Yuan et al., "Simple Testing Can Prevent Most Critical Failures" (OSDI 2014)](https://www.usenix.org/conference/osdi14/technical-sessions/presentation/yuan) - doc
- [JUnit User Guide: Parameterized Tests](https://docs.junit.org/current/user-guide/#writing-tests-parameterized-tests) - doc

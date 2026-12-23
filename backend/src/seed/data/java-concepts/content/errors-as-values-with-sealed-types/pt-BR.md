---
version: 1.0
updatedAt: 2026-12-23
title: "Erros como valores com tipos selados"
summary: "Cartão recusado não é falha do programa. Devolver a recusa como um tipo selado faz o compilador cobrar cada caso. E a armadilha: com @Transactional, o erro devolvido como valor gravou no banco."
---
## Objective

"O cartão foi recusado" não é uma falha do programa. Acontece todo dia, a tela tem uma mensagem para isso, e quem chama o método **precisa** tratar.

Com uma exceção, nada diz isso. A assinatura é `Payment pay(Order o)`, e quem chama descobre que existe recusa quando ela aparece em produção. Com `sealed` e `switch`, o Java agora tem outro jeito: devolver a recusa como mais uma resposta possível, e deixar o compilador cobrar.

Este conceito mostra como fazer, quanto custa cada forma, e a armadilha que as transações do Spring escondem.

## Use Cases

- **Recusas de negócio**: sem saldo, cupom vencido, lugar ocupado.
- **Validação** que precisa devolver vários motivos.
- **Leitura de arquivos ou mensagens**, em que uma linha ruim é normal e não pode parar o resto.
- **Integrações** em que cada tipo de recusa pede uma ação diferente.

## Deep Dive

### O tipo conta a verdade

```java
sealed interface Result {
    record Paid(String id) implements Result {}
    record Declined(String reason) implements Result {}
    record LimitExceeded(int max) implements Result {}
}

String text(Result result) {
    return switch (result) {
        case Result.Paid(var id) -> "paid " + id;
        case Result.Declined(var reason) -> "declined: " + reason;
        case Result.LimitExceeded(var max) -> "limit " + max;
    };
}
```

Quem chama recebe um `Result`, e não consegue chegar ao `id` sem passar pelo `switch`. Não há `default`, e é de propósito.

No mês que vem alguém acrescenta um caso novo, ou esquece um. Tirei o `LimitExceeded` do `switch`:

```text
error: the switch expression does not cover all possible input values
```

Cada lugar que precisa decidir algo aparece ao compilar. Com um `default`, ou com uma exceção, todos ficariam calados.

### Qual usar

Pergunte: **quem chama diretamente tem algo a fazer a respeito?**

| Situação | Forma |
|---|---|
| quem chama decide o que fazer, e faz parte do dia normal | valor |
| pode não existir, sem motivo a explicar | `Optional` |
| um bug: argumento nulo, estado impossível | exceção |
| infraestrutura: banco fora, disco cheio | exceção |

Nos dois últimos, quase ninguém no meio do caminho sabe o que fazer. A exceção sobe sozinha até quem trata no topo, e ela é boa nisso. Transformar tudo em valor obriga dez métodos a repassar um erro que não é deles.

### O custo

Criar o erro e entregar a quem chamou, com a pilha em profundidades diferentes:

| Chamadas a mais na pilha | Valor | Exceção | Exceção sem a pilha registrada |
|---|---|---|---|
| 5 | 22 ns | 1.052 ns | 237 ns |
| 50 | 26 ns | 2.780 ns | 993 ns |
| 200 | 401 ns | 8.317 ns | 4.176 ns |

A maior parte do custo de uma exceção é anotar a pilha, e ele cresce com a profundidade. Em uma aplicação Spring, são facilmente mais de 50 chamadas.

Importa? Para um cartão recusado depois de 200 ms de rede, não. Para validar um milhão de linhas de um arquivo, são 3 segundos contra quase nada. Escolha pela clareza, e use o custo como desempate. (É uma medição simples, com um laço. Para decidir algo com base em nanossegundos, use JMH.)

### A armadilha: a transação grava

```java
@Transactional
public Result pay(Order order) {
    orders.save(order);
    if (!gateway.accepts(order)) return new Result.Declined("no funds");   // the order was saved
    ...
}
```

O `@Transactional` desfaz quando uma **exceção** passa por ele. Um valor devolvido é um sucesso para ele. Testei três métodos que gravam uma linha e depois recusam:

| Método | A linha foi gravada? |
|---|---|
| devolve `Declined` | **sim** |
| marca para desfazer e devolve `Declined` | não |
| lança uma exceção | não |

Quem troca exceção por valor em um serviço com transação introduz esse bug sem nenhum teste reclamar, se o teste só olha o retorno.

A melhor saída é a ordem: **decida primeiro, grave depois**. Se não for possível, marque:

```java
TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
return new Result.Declined("no funds");
```

### Não crie uma biblioteca

É tentador escrever um `Result<T, E>` genérico, com `map`, `flatMap` e `recover`. Em linguagens com sintaxe própria para isso, é ótimo. Em Java, vira uma corrente de lambdas que ninguém consegue depurar. Um tipo `sealed` para cada operação, com nomes do negócio, diz mais e não precisa de nada.

E quem recebe um `Result` pode **ignorar**, chamando o método sem olhar o retorno. O compilador não reclama. O Error Prone tem a anotação `@CheckReturnValue` para isso.

## Trade-offs

- **Não é para substituir exceções.** É para tirar delas o que nunca foi excepcional.
- **Precisa do Java 21 ou mais novo** para ser confortável, com padrões no `switch`.
- **Cada caso novo quebra quem usa.** Dentro do mesmo sistema, essa é a vantagem. Em uma biblioteca publicada, é uma mudança incompatível.
- **Atravessar camadas tem custo.** Se a recusa tem que subir por cinco métodos, uma exceção de negócio pode ser mais simples.
- **Seja consistente.** Metade dos serviços devolvendo valores e metade lançando, sem critério, é pior que qualquer um dos dois. Escreva a regra da tabela, e siga.

## Documentation Links

- [JEP 409: Sealed Classes](https://openjdk.org/jeps/409) - doc
- [JEP 441: Pattern Matching for switch](https://openjdk.org/jeps/441) - doc
- [Spring Framework: Rolling Back a Declarative Transaction](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/rolling-back.html) - doc

---
version: 1.1
updatedAt: 2026-12-24
title: "A Estratégia da Pirâmide de Testes"
summary: Quantos testes ter em cada nível, com tempos medidos, como separá-los no Maven e o erro do Failsafe que faz um teste quebrado passar.
---
## Objective

A pirâmide de testes é uma ideia simples: tenha **muitos** testes rápidos, **alguns** de integração e **poucos** que usam o sistema inteiro. Esta lição mostra o motivo com tempos medidos, como separar os grupos no Maven e um erro de configuração que faz um teste quebrado **passar**.

## Use Cases

- Reduzir um CI que leva 40 minutos.
- Decidir em que nível testar uma regra.
- Rodar só os testes rápidos antes de cada commit.

## Deep Dive

### Os três níveis

```mermaid
flowchart TD
    E["poucos: o sistema inteiro, pela tela ou pela API"] --> I["alguns: com um banco real ou um container"]
    I --> U["muitos: só código, na memória"]
```

### Por que essa proporção

Tempos que medi nas lições desta trilha:

| Teste | Tempo |
|---|---|
| 1.000 verificações de uma regra, na memória | 1,2 ms |
| 5 testes de processamento e leitura de um arquivo | 30 ms |
| 5 testes com Spring e PostgreSQL em um container | 5,5 s |

Um teste com banco custa cerca de um segundo. Um teste de uma regra é quase de graça. Se você tem 50 combinações de desconto, teste-as na memória e use o banco para **uma** compra completa.

### Escolha o nível pela pergunta

| Pergunta | Nível |
|---|---|
| o desconto para 3 produtos está certo? | na memória |
| a consulta devolve só os clientes ativos? | banco real |
| a API recusa um pedido sem login? | a API, sem tela |
| um cliente consegue comprar do início ao fim? | o sistema inteiro, um ou dois testes |

**Teste no nível mais baixo que consegue encontrar o erro.** E não repita a mesma verificação em todos.

### Separe os grupos no Maven

Por convenção, `*Test` roda com o Surefire, e `*IT`, com o Failsafe:

```xml
<plugin>
  <artifactId>maven-failsafe-plugin</artifactId>
  <version>3.6.1</version>
  <executions>
    <execution>
      <goals>
        <goal>integration-test</goal>
        <goal>verify</goal>
      </goals>
    </execution>
  </executions>
</plugin>
```

- `mvn test`: só os rápidos.
- `mvn verify`: todos.

### O erro que esconde um teste quebrado

Criei um `DatabaseIT` que sempre falha:

| Configuração | Resultado do build |
|---|---|
| Failsafe com os dois goals, `mvn verify` | **falha**, correto |
| Failsafe sem o goal `verify` | `BUILD SUCCESS` |
| os dois goals, mas com o comando `mvn integration-test` | `BUILD SUCCESS` |
| sem o Failsafe | `BUILD SUCCESS`, e o teste nem rodou |

O `integration-test` só roda e registra. Quem faz o build falhar é o `verify`. Confira o seu `pom.xml` e o comando do CI.

### Se a sua pirâmide está invertida

Muitos testes pela tela e poucos das regras: lentos, e falham por motivos que não são erros. Não apague tudo de uma vez:

1. Escolha o teste mais lento ou o mais instável.
2. Escreva a mesma verificação em um nível mais baixo.
3. Apague o antigo.

## Trade-offs

- **O formato é um guia, não uma lei.** Um sistema que só salva e lê dados tem poucas regras, e mais testes com banco fazem sentido.
- **Testes com container ficaram baratos.** Hoje, usar o banco real é melhor do que simulá-lo.
- **Muitos testes pequenos não provam que o sistema inicia.** Tenha pelo menos um que usa tudo.

## Documentation Links

- [A Pirâmide de Testes Prática: Martin Fowler / Ham Vocke](https://martinfowler.com/articles/practical-test-pyramid.html) (doc)
- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/) (doc)
- [JUnit in Action, 3rd Ed., Cap. 22, "Implementing a test pyramid strategy with JUnit 5," pp. 471-491 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)

---
version: 1.1
updatedAt: 2026-12-24
title: "Teste por Tipo de Código: Os Quatro Quadrantes"
summary: Quatro tipos de código e como testar cada um, o que fazer com as classes que misturam tudo e por onde começar em um projeto antigo.
---
## Objective

Você não tem tempo para testar tudo da mesma forma. Esta lição divide o código em quatro tipos e diz como testar cada um. Com isso, o esforço vai para onde um erro custa mais.

## Use Cases

- Começar os testes de um projeto que não tem nenhum.
- Decidir se uma classe precisa de um teste unitário, de integração ou de nenhum.
- Explicar por que uma classe é tão difícil de testar.

## Deep Dive

### Duas perguntas sobre cada classe

1. Ela tem **regras** importantes: condições, cálculos, dinheiro?
2. Ela fala com **muitos outros**: banco, rede, vários serviços?

| | Fala com poucos | Fala com muitos |
|---|---|---|
| **Tem regras** | regras: **muitos testes unitários** | misturado: **divida primeiro** |
| **Não tem regras** | código simples: sem teste próprio | coordenação: **poucos testes de integração** |

### Como é cada um

- **Regras.** `ShippingCalculator`, `PasswordPolicy`. São o melhor investimento: fáceis de testar, e um erro custa caro.
- **Coordenação.** Um controller ou um serviço que busca, chama a regra e salva. Um teste com um banco real prova que as partes estão ligadas. Um teste com tudo em mock só repete o código.
- **Código simples.** Getters, records, configuração. Ele é executado pelos outros testes.
- **Misturado.** Um `OrderService` de 600 linhas que calcula descontos e envia e-mails. É onde os erros moram, e onde é mais difícil testar.

### O que fazer com o código misturado

Não escreva um teste com dez mocks. Tire a regra de lá:

```java
// antes: tudo em OrderService.finish()
var order = orders.find(id);
int discount = /* 40 linhas de condições */ 0;
orders.save(order.withDiscount(discount));

// depois
var order = orders.find(id);
orders.save(order.withDiscount(Discounts.of(order, today)));
```

O `Discounts` vira uma classe de regras, com muitos testes rápidos. O serviço vira coordenação, com um ou dois (veja `functional-architecture-and-testability`).

### Por onde começar em um projeto antigo

O Git sabe quais arquivos mudam mais:

```bash
git log --since='6 months ago' --format= --name-only -- '*.java' \
  | sort | uniq -c | sort -rn | head -20
```

Quem muda muito **e** tem muitas regras vem primeiro. Uma classe feia em que ninguém mexe há três anos pode esperar.

Antes de dividir uma dessas classes, escreva um ou dois testes do que ela faz hoje, mesmo que sejam lentos. Eles protegem você durante a mudança.

## Trade-offs

- **A mesma meta de cobertura para tudo é um desperdício.** Exija muito das regras e pouco do resto.
- **A divisão não é exata.** Na dúvida, pergunte quanto custaria um erro ali.
- **Código simples pode virar regra.** Quando aparece o primeiro `if`, é hora do primeiro teste.

## Documentation Links

- Vladimir Khorikov, *Unit Testing Principles, Practices, and Patterns* (Manning, 2020), Capítulo 7 "Refactoring Toward Valuable Unit Tests", "Identifying the Code to Refactor", pp. 152-155 (book)
- Gerard Meszaros, *xUnit Test Patterns: Refactoring Test Code* (Addison-Wesley, 2007), origem do padrão Humble Object (book)

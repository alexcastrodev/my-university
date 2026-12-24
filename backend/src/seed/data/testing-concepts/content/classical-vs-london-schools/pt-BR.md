---
version: 1.1
updatedAt: 2026-12-24
title: "Escolas Clássica vs. London de Teste Unitário"
summary: Duas escolas de testes unitários discordam sobre o que trocar por mocks: o que cada uma faz, uma comparação medida e uma regra prática para decidir.
---
## Objective

Duas pessoas experientes podem discordar sobre o mesmo teste: uma troca todas as outras classes por mocks, e a outra usa as reais. Elas seguem duas escolas, chamadas de **Londres** e **clássica**. Esta lição explica o que cada uma substitui, mostra o efeito com um exemplo medido e dá uma regra prática.

## Use Cases

- Entender uma discussão em uma revisão sobre "isto não é um teste unitário".
- Decidir se uma classe sua deve ser real ou um mock em um teste.
- Combinar um padrão para o time.

## Deep Dive

### A diferença está na palavra "isolado"

As duas concordam que um teste unitário é pequeno, rápido e isolado. Discordam sobre o que isolar:

| | Londres | Clássica |
|---|---|---|
| Isola | a classe das outras classes | um teste do outro teste |
| Uma "unidade" é | uma classe | um comportamento, com uma ou mais classes |
| Substitui | quase todas as dependências | só o que é compartilhado ou muda sozinho |
| Uma falha mostra | exatamente qual classe | qual comportamento |

### O que significa "compartilhado ou muda sozinho"

- **Compartilhado:** um teste deixa algo que outro vê. Exemplos: um banco, um arquivo, um campo `static`.
- **Muda sozinho:** o relógio, números aleatórios, a rede.

Uma calculadora de impostos sua não é nenhum dos dois. Na escola clássica, ela entra no teste de verdade.

### A mesma classe, nos dois estilos

```java
// Londres
Taxes taxes = mock(Taxes.class);
when(taxes.on(9000)).thenReturn(1800);
var checkout = new Checkout(taxes);

// Clássica
var checkout = new Checkout(new RealTaxes());
```

Mudei o código de três formas e rodei os dois (os detalhes estão em `four-pillars-of-a-good-unit-test`):

| Mudança | Londres | Clássica |
|---|---|---|
| refatoração sem um erro | **falha** | passa |
| erro em `Checkout` | falha | falha |
| erro em `RealTaxes` | **passa** | falha |

O estilo de Londres apontou a classe com mais precisão, mas quebrou sem motivo e não viu um erro entre as duas classes.

### Uma regra prática

1. Classe sua, na memória: use a **real**.
2. Banco: use um **real**, em um container (veja `managed-vs-unmanaged-dependencies`).
3. Outra empresa ou outro time, e-mail, pagamento: use um **substituto**.
4. Hora e números aleatórios: **receba** o valor ou um `Clock`.

## Trade-offs

- **No estilo clássico, um erro pode quebrar muitos testes.** Rode os testes com frequência: a causa está no que você acabou de mudar.
- **O estilo de Londres ajuda a desenhar de fora para dentro.** Você define as interfaces antes de elas existirem. Quando as classes reais ficarem prontas, troque os mocks por elas.
- **Não reescreva tudo por causa da escola.** Mude os testes que quebram sem motivo, quando mexer neles.

## Documentation Links

- Vladimir Khorikov, *Unit Testing Principles, Practices, and Patterns* (Manning, 2020), Capítulo 2 "What Is a Unit Test?", pp. 20-36 (book)
- Kent Beck, *Test-Driven Development: By Example* (Addison-Wesley, 2002), referência canônica da escola clássica (book)
- Steve Freeman & Nat Pryce, *Growing Object-Oriented Software, Guided by Tests* (Addison-Wesley, 2009), referência canônica da escola London (book)

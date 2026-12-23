---
version: 1.0
updatedAt: 2026-12-23
title: "Testes de snapshot e de aprovação em Java"
summary: "Um recibo com a quantidade errada passou por três asserts, e o snapshot pegou. E um erro de arredondamento passou pelos dois. Como usar, como lidar com datas e ids, e quando não usar."
---
## Objective

Alguns resultados são grandes: um recibo, um PDF, um e-mail, o JSON de uma API com 40 campos. Escrever um `assertEquals` por campo cansa, então as pessoas conferem dois ou três, e o resto fica sem teste.

O **teste de snapshot**, ou de aprovação, inverte o trabalho. O teste salva o resultado inteiro em um arquivo. Você lê, e **aprova**. Dali em diante, qualquer diferença faz o teste falhar e mostra exatamente o que mudou.

Este conceito usa o ApprovalTests em Java, e mostra também o que esse tipo de teste não pega.

## Use Cases

- **Texto grande**: um e-mail, um recibo, um relatório, SQL gerado, HTML.
- **O contrato de uma API**: qualquer campo que aparece, some ou muda de nome.
- **Código antigo sem testes**: registre o que ele faz hoje, antes de mexer. São os testes de caracterização de `strangler-fig-and-characterization-tests`.
- **Mensagens de erro** e a saída de ferramentas de linha de comando.

## Deep Dive

### A primeira vez

```xml
<dependency>
    <groupId>com.approvaltests</groupId>
    <artifactId>approvaltests</artifactId>
    <version>32.2.0</version>
    <scope>test</scope>
</dependency>
```

```java
@Test
void receipt() {
    Approvals.verify(receiptFor(order));
}
```

A primeira execução **falha**, de propósito: ainda não há nada aprovado. Ela cria `ReceiptTest.receipt.received.txt` ao lado do teste. Você abre, confere se está certo, e renomeia para `ReceiptTest.receipt.approved.txt`. Esse arquivo vai para o git, e o `received` vai para o `.gitignore`.

As execuções seguintes comparam. Se for diferente, o teste falha, e localmente abre a sua ferramenta de comparação.

### O que os asserts comuns deixam passar

O recibo de uma compra, com um teste normal ao lado:

```java
assertTrue(receipt.contains("coffee"));
assertTrue(receipt.contains("Total"));
assertEquals(7, receipt.lines().count());
```

Introduzi três bugs, um de cada vez:

| Bug | Asserts | Snapshot |
|---|---|---|
| o recibo mostra sempre quantidade 1 | **passou** | falhou |
| a última linha sumiu | falhou | falhou |
| o imposto é arredondado para baixo, e não para o mais próximo | **passou** | **passou** |

No primeiro, o recibo dizia `coffee 1 x 1.20 = 2.40`, e os asserts acharam "coffee" e "Total" e ficaram satisfeitos. O snapshot vê tudo.

O terceiro é a parte honesta. O imposto dessa compra era 3,7605, que dá 3,76 com os dois arredondamentos. **Um snapshot vê o resultado inteiro, e só os exemplos que você escolheu.** Para regras de cálculo, escreva testes normais com os casos difíceis.

### O que muda a cada execução

Com um id de pedido e a hora atual no texto, o teste falhou em todas as execuções, sem bug nenhum. Há duas soluções. A melhor é controlar a origem: receber um `Clock` e um gerador de ids, e passar valores fixos no teste.

Quando não é possível, apague antes de comparar:

```java
Approvals.verify(receipt, new Options(Scrubbers.scrubAll(
        new GuidScrubber(),
        new RegExScrubber("\\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z", "[time]"))));
```

O arquivo aprovado ficou assim:

```text
Receipt guid_1 [time]
coffee     2 x   1.20 =     2.40
bread      1 x   0.90 =     0.90
cheese     3 x   4.35 =    13.05
Tax        3.76
Total      20.11
Thank you, visit us again
```

O `GuidScrubber` numera os ids: o mesmo sempre vira `guid_1`. Assim você ainda percebe se um id que deveria se repetir mudou. Outras coisas que variam: a ordem de um `HashMap`, o idioma e o fuso da máquina, a quebra de linha no Windows.

### Na revisão de código

O arquivo `.approved` é onde esta técnica ganha ou perde o valor. No pull request, a diferença aparece como texto:

```diff
-Total      20.11
+Total      20.10
```

Quem revisa vê o efeito da mudança, e não só o código. Isso funciona se o arquivo é pequeno e legível. Com 3.000 linhas, ninguém lê, e aprovar vira reflexo.

### No build

No servidor de build, um teste sem arquivo aprovado deve falhar, nunca criar um e passar. O ApprovalTests falhou nesse caso com `Failed Approval`. Em outras ferramentas, confira essa opção: em algumas, aceitar snapshots novos é o padrão fora do CI.

## Trade-offs

- **Ele diz que algo mudou, não que está errado.** Quem decide é você, a cada vez. Um assert normal diz qual é a regra.
- **Muitos snapshots quebram juntos.** Mudar uma palavra no rodapé faz 80 testes falharem. A tentação é aprovar tudo sem olhar, e um bug de verdade vai junto. Teste pedaços, e não a página inteira em cada teste.
- **A primeira aprovação é a mais importante.** Se você aprova um resultado errado, o teste passa a **proteger o bug**. Em código antigo isso é intencional; em código novo, é uma armadilha.
- **Não serve para um valor só.** `assertEquals(20.11, total)` é melhor: o valor esperado está no teste, e não em outro arquivo.
- **Dê um bom nome ao teste.** O arquivo recebe esse nome, e é tudo o que o revisor tem para entender o que é.

## Documentation Links

- [ApprovalTests.Java](https://github.com/approvals/ApprovalTests.Java) - doc
- [ApprovalTests: documentation and videos](https://approvaltests.com/) - doc

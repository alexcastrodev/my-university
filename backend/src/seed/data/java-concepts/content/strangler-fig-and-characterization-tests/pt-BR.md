---
version: 1.0
updatedAt: 2026-12-23
title: "Strangler fig e testes de caracterização"
summary: "Trocar um sistema antigo aos poucos, com ele no ar. Um teste com 216 combinações achou 22 diferenças em uma reescrita que parecia igual, todas nos estornos."
---
## Objective

Trocar um sistema antigo em partes, com ele no ar, sem uma grande reescrita que leva dois anos. Duas técnicas trabalham juntas: **strangler fig** (a figueira estranguladora), que move o tráfego aos poucos, e **testes de caracterização**, que registram o que o código antigo faz antes de você mexer nele.

## Use Cases

- Um sistema que ninguém tem coragem de mudar, sem testes e sem documentação.
- Sair de um monólito, de um framework antigo ou de um fornecedor externo.
- Reescrever uma função de cálculo cheia de exceções de que ninguém se lembra.

## Deep Dive

### A figueira estranguladora

Martin Fowler tirou o nome de uma planta que cresce em volta de uma árvore até tomar o lugar dela. Em software:

```mermaid
flowchart LR
    U[Usuários] --> F[Fachada]
    F -->|"/invoices"| N[Novo]
    F -->|o resto| L[Legado]
```

1. Coloque uma fachada na frente do sistema antigo: um proxy, um gateway, ou uma interface no código. Ela só repassa tudo. Faça o deploy.
2. Escolha **uma** parte pequena e escreva de novo.
3. Desvie essa parte na fachada. Se der errado, desvie de volta: é uma configuração.
4. **Apague** a parte antiga.
5. Repita.

Em qualquer momento há um sistema que funciona. Se o orçamento acaba no meio, o que foi feito tem valor. Em uma reescrita completa, nada tem valor antes do fim.

### Teste de caracterização

O código antigo não tem especificação. **Ele é** a especificação, inclusive os defeitos de que alguém depende. Um teste de caracterização, termo de Michael Feathers, não diz o que o código deveria fazer. Registra o que ele faz.

A função a ser trocada:

```java
public static String fee(int age, double amount, String country) {
    double f = 0;
    if (country != null && country.equals("PT")) {
        if (age < 18) f = 0; else if (amount > 100) f = amount * 0.02; else f = 2;
    } else {
        f = amount * 0.03; if (age > 65) f = f / 2; if (f < 1) f = 1;
    }
    if (amount < 0) f = -f;
    return String.valueOf(Math.round(f * 100) / 100.0);
}
```

E uma versão mais limpa, que parece igual:

```java
double f = "PT".equals(country)
    ? (age < 18 ? 0 : amount >= 100 ? amount * 0.02 : 2)
    : Math.max(1, amount * 0.03 * (age > 65 ? 0.5 : 1));
```

Em vez de pensar em casos, gere as combinações, com os valores em volta de cada limite do código:

```java
for (int age : new int[]{0, 17, 18, 65, 66, 90})
    for (double amount : new double[]{-50, 0, 1, 33, 34, 99.99, 100, 100.01, 5000})
        for (String country : new String[]{"PT", "pt", "BR", null})
            assertEquals(Legacy.fee(age, amount, country), New.fee(age, amount, country));
```

**216 casos, 22 diferenças.** Todas com valor negativo: o último `if`, dos estornos, foi esquecido. A revisão não viu, porque o código "parece igual". A troca de `>` por `>=`, que parece suspeita, não fez diferença: 2% de 100 é exatamente 2.

O relatório do JaCoCo e os mutantes do PIT ajudam a achar quais combinações faltam (veja `mutation-testing-with-pit`).

### Quando a saída é grande

Guarde em um arquivo, coloque no Git, e compare a cada execução. Isso é o **golden master**, ou teste de aprovação. Tire o que varia (datas, ids) antes de comparar.

### Em produção: comparar sem risco

Os dados reais têm casos que ninguém imaginou. Rode os dois, responda com o antigo, e registre as diferenças:

```java
var old = legacy.fee(request);
executor.submit(() -> {
    var fresh = newService.fee(request);
    if (!fresh.equals(old)) log.warn("difference {} {} {}", request.id(), old, fresh);
});
return old;
```

Isso só serve para **leitura** ou cálculo. Se o novo grava, cobra ou envia um e-mail, o efeito acontece duas vezes.

Quando passar uma semana sem diferença, desvie 1% dos usuários, depois 10%, depois todos.

### Os dados são a parte difícil

Enquanto os dois sistemas convivem, quem é o dono de cada tabela? Escolha **um só** para gravar cada dado. O outro lê, por uma API ou pela replicação das mudanças (veja `change-data-capture`). Dois sistemas gravando na mesma tabela é a forma mais comum de parar a migração no meio.

### Achei um defeito: corrijo agora?

Não. Reproduza o comportamento, com um teste que tenha o defeito no nome, e corrija depois, em uma mudança separada. Se você muda a plataforma e o comportamento juntos, ninguém sabe qual dos dois causou a diferença.

## Trade-offs

- **Dois sistemas por um tempo.** Operação dobrada, e a fachada é mais um ponto de falha.
- **O fim precisa de uma data.** Os últimos 20% são o que ninguém quer fazer, e muitas migrações param ali, para sempre com dois sistemas.
- **Um teste de caracterização congela defeitos.** Apague-o, ou troque por testes de intenção, quando o código novo for o único.
- **Para algo pequeno, reescreva.** Se cabe em uma ou duas semanas e tem testes, a fachada custa mais que a troca.

## Documentation Links

- [Martin Fowler: Strangler Fig](https://martinfowler.com/bliki/StranglerFigApplication.html) - doc
- [Michael Feathers: Characterization Testing](https://michaelfeathers.silvrback.com/characterization-testing) - doc

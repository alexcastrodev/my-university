---
version: 1.1
updatedAt: 2026-12-25
title: "Mapeamento de Herança: TPH, TPT e TPC"
summary: "Cartão, Pix e boleto são todos pagamentos, mas o banco não tem herança. Os três jeitos de guardar, com o tempo de cada um em 100 mil pagamentos, e os quatro últimos dígitos que sumiram sem erro."
---
## Objective

Em C#, um pagamento com cartão **é** um pagamento, com algo a mais:

```csharp
public abstract class Payment { public int Id { get; set; } public decimal Amount { get; set; } }
public class CardPayment : Payment { public string Last4 { get; set; } = ""; }
public class PixPayment : Payment { public string Key { get; set; } = ""; }
```

Um banco de dados só conhece tabelas. Pense numa gaveta de documentos: você põe tudo na mesma pasta, com alguns campos vazios, ou uma pasta para cada tipo? O EF Core tem três respostas. Esta lição mostra cada uma, com o tempo, e quando usar.

## Use Cases

- Pagamentos, avisos ou funcionários de vários tipos.
- Decidir como guardar uma família de classes.
- Ler uma tabela que tem uma coluna `Discriminator`.

## Deep Dive

Rodei no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18, e 100 mil pagamentos de 4 tipos.

### Antes, um perigo

O EF Core não procura as classes filhas. Registrei só o `Payment`, que neste teste não era `abstract`, e salvei um cartão:

```csharp
modelBuilder.Entity<Payment>();   // o cartão não foi registrado

db.Add(new CardPayment { Amount = 10, Last4 = "4242" });
await db.SaveChangesAsync();      // nenhum erro
```

Salvou. Quando li de volta, era um simples `Payment`. O `Last4` **se perdeu**, sem nenhum aviso. Registre cada classe filha, com `modelBuilder.Entity<CardPayment>()` ou um `DbSet`.

### Os três jeitos

| | TPH | TPT | TPC |
|---|---|---|---|
| Ideia | Uma tabela para tudo | Uma para a parte comum, e uma para cada tipo | Uma tabela completa para cada tipo |
| O `Last4` pode ser obrigatório no banco | Não diretamente | Sim | Sim |
| Ler todos os tipos | Uma tabela | Junta todas | Junta todas |
| Outra tabela pode apontar para `Payment` | Sim | Sim | **Não** |

E o tempo, no .NET 11:

| Busca | TPH | TPT | TPC |
|---|---|---|---|
| Os 50 primeiros, de qualquer tipo | 0,6 ms | 1,1 ms | 0,4 ms |
| Os 999 maiores, de qualquer tipo | 4,9 ms | **9,2 ms** | 3,9 ms |
| Um tipo, por um campo sem índice | 4,7 ms | 1,3 ms | 0,9 ms |

A última linha parece ruim para o TPH, mas é só a falta de um índice. Com um índice em `Last4`, os três levaram menos de 1 ms.

### Comece com TPH

É o padrão, e a documentação do EF Core também recomenda começar por ele. Há uma coluna que diz o tipo de cada linha. Dê a ela um nome e valores claros:

```csharp
modelBuilder.Entity<Payment>()
    .HasDiscriminator<string>("Kind")
    .HasValue<CardPayment>("card")
    .HasValue<PixPayment>("pix");
```

Por que escolher os valores? Por padrão, o EF Core salva **o nome da classe**. Simulei a troca do nome de uma classe, e a leitura falhou:

```text
No discriminators matched the discriminator value 'OldCard'.
```

Com `"card"` escolhido por você, a classe pode mudar de nome à vontade.

As colunas de cada tipo aceitam nulo, porque um Pix não tem `Last4`. Para o banco exigir isso só dos cartões, adicione uma regra:

```csharp
modelBuilder.Entity<Payment>().ToTable(t => t.HasCheckConstraint(
    "card_needs_last4", """
    "Kind" <> 'card' OR "Last4" IS NOT NULL
    """));
```

Tentei salvar um cartão sem `Last4` com SQL à mão, e o banco recusou.

### Quando usar os outros

O **TPT** tem as tabelas mais limpas, e é o mais lento ao ler todos os tipos: com 4 tipos, são 4 junções. Faz sentido quando as tabelas já existem assim.

O **TPC** é bom quando você quase sempre busca um tipo só. O preço é que nenhuma tabela pode apontar para "um pagamento qualquer". Criei um reembolso do pagamento 999, que não existe, e o banco **aceitou**.

## Trade-offs

- **Muitos tipos com muitos campos próprios** fazem do TPH uma tabela larga, cheia de colunas vazias. Aí compare com o TPC.
- **Trocar de jeito depois é uma migration com dados sendo movidos.** Decida antes de ter milhões de linhas.
- **Talvez você não precise de herança.** Se só um campo muda, uma coluna `Type` basta.

## Documentation Links

- [Inheritance, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/inheritance) (doc)
- [Modeling for performance, inheritance mapping, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/modeling-for-performance#inheritance-mapping) (doc)
- [What's new in EF Core 7, table-per-concrete-type mapping, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-7.0/whatsnew#table-per-concrete-type-tpc-inheritance-mapping) (doc)
- [SQLite EF Core database provider limitations, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/limitations) (doc)
- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)

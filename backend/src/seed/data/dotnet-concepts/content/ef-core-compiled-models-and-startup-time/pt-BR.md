---
version: 1.1
updatedAt: 2026-12-25
title: "Modelos compilados do EF Core e tempo de startup"
summary: "Um sistema com 300 tabelas foi de 1,1 s para 0,5 s até a primeira consulta. Mas esqueci de gerar o modelo de novo, e o filtro que separa os clientes foi ignorado, sem erro. Quando compensa, e como não cair nisso."
---
## Objective

Quando o programa abre, o EF Core lê as suas classes e desenha um mapa do banco. Esse mapa é o **modelo**. Com muitas tabelas, isso leva tempo.

O modelo compilado deixa o mapa pronto, dentro do programa. É como imprimir o mapa em casa em vez de desenhá-lo a cada viagem. Tempo até a primeira consulta, no .NET 10:

| Tabelas | Sem | Com o modelo compilado |
|---|---|---|
| 20 | 606 ms | 428 ms |
| 300 | 1.140 ms | **511 ms** |

O perigo está no nome: um mapa impresso não muda quando a rua muda. Esta lição mostra os dois lados.

## Use Cases

- Um programa com centenas de tabelas que demora a abrir.
- Funções na nuvem, que abrem e fecham o tempo todo.
- Descobrir por que uma coluna nova "não existe".

## Deep Dive

Rodei no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18, abrindo o programa 6 vezes em cada caso. No .NET 11 o computador estava ocupado, e os números variaram mais, mas o ganho foi na mesma direção.

### Gerando

```bash
dotnet ef dbcontext optimize --output-dir CompiledModels --namespace Shop.CompiledModels
```

O comando cria um arquivo para cada tabela, e mais alguns. Com 300 tabelas, foram 303 arquivos.

Você não precisa mudar mais nada. O EF Core **acha o modelo sozinho**, e o `OnModelCreating` para de rodar. Contei: de 1 vez para 0.

O ganho acontece uma vez só, quando o programa abre. As consultas depois disso levam o mesmo tempo.

### O perigo: o mapa velho

Mudei as classes, e não rodei o comando de novo:

| Mudei | O que aconteceu |
|---|---|
| Uma propriedade nova na classe | O EF Core não sabe que ela existe |
| Um filtro novo com `HasQueryFilter` | **O filtro foi ignorado** |

Não houve erro ao compilar nem ao abrir. O segundo caso é grave. Se o filtro separa os dados de [dois clientes](multi-tenancy-discriminator-vs-database-per-tenant), um vê os dados do outro.

E há um detalhe: o modelo compilado **não aceita filtros**. Com um deles, o comando se recusa a gerar:

```text
Compiled model can't be generated, because query filters are not supported.
```

Mas os arquivos velhos ficam lá, e continuam em uso. Se você usa filtros, não use modelo compilado. Se já tem os arquivos, apague-os.

### Como não esquecer

O melhor jeito é gerar a cada publicação, e nunca guardar os arquivos. Adicione o pacote `Microsoft.EntityFrameworkCore.Tasks`, e publique:

```bash
# .NET 11
dotnet publish -c Release -p:EFScaffoldModelStage=publish

# .NET 10
dotnet publish -c Release -p:EFOptimizeContext=true
```

O nome mudou. No .NET 11, o antigo dá um erro que diz o que usar. Os dois comandos também ligam a preparação das consultas, que ainda é experimental, e dão um aviso sobre isso.

Se você prefere guardar os arquivos no repositório, confira no pipeline que eles estão atualizados:

```bash
cp -r CompiledModels /tmp/before
dotnet ef dbcontext optimize --output-dir CompiledModels --namespace Shop.CompiledModels
diff -r -I 'Guid' CompiledModels /tmp/before
```

O `diff` falha se algo mudou. O `-I 'Guid'` ignora uma linha com um identificador, que é diferente a cada vez.

### Vale a pena?

Meça antes o tempo do seu programa até a primeira consulta. Com 20 tabelas, ganhei menos de 0,2 s a cada abertura. Não paga o risco. Com centenas de tabelas, ou abrindo o programa o tempo todo, pode pagar.

## Trade-offs

- **Não funciona com filtros**, e a documentação cita também *lazy loading* e outros casos. Veja a lista antes.
- **É mais um passo no build**, e centenas de arquivos gerados se você os guardar.
- **Não acelera as consultas.** Para isso, veja [como as consultas são traduzidas](query-translation-and-performance).

## Documentation Links

- [Compiled models, advanced performance topics, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/advanced-performance-topics#compiled-models) (doc)
- [Breaking changes in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/breaking-changes) (doc)
- [NativeAOT support and precompiled queries (experimental), EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/nativeaot-and-precompiled-queries) (doc)
- [dotnet ef dbcontext optimize, EF Core tools reference, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dotnet#dotnet-ef-dbcontext-optimize) (doc)
- [What's new in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/whatsnew) (doc)

---
version: 1.0
updatedAt: 2026-12-23
title: "Dados Espaciais: NetTopologySuite e SRID"
summary: "Lojas em um raio de 5 km com EF Core 11 e PostGIS, e os três erros que não dão exceção: latitude e longitude trocadas, distância em graus em vez de metros, e a consulta que ignora o índice (1.248 ms contra 3,6 ms em 300 mil pontos)."
---
## Objective

"Lojas em um raio de 5 km" parece uma consulta simples, e dá resultados errados ou lentos por motivos que não aparecem no código. As coordenadas foram trocadas, a distância veio em graus, ou o banco calculou a distância até todas as linhas.

O EF Core trabalha com dados espaciais pelo **NetTopologySuite** (NTS), que dá os tipos (`Point`, `Polygon`), e o banco faz o cálculo. A velocidade vem de um índice para dados em mais de uma dimensão: a R-tree, descrita por Guttman em 1984, ou uma variação dela.

As saídas vêm do EF Core 11 com PostgreSQL 17 e PostGIS 3.5. As ideias valem também para o SQL Server.

## Use Cases

- **Encontrar o que está perto**: lojas, motoristas, imóveis.
- **Saber se um ponto está dentro de uma área**: zonas de entrega, bairros.
- **Ordenar por distância** e mostrar quão longe cada um está.

## Deep Dive

### Configuração

```bash
dotnet add package Npgsql.EntityFrameworkCore.PostgreSQL.NetTopologySuite
```

```csharp
options.UseNpgsql(connectionString, o => o.UseNetTopologySuite());
```

```csharp
public class Shop
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public required Point Location { get; set; }
}

modelBuilder.HasPostgresExtension("postgis");
modelBuilder.Entity<Shop>(b =>
{
    b.Property(s => s.Location).HasColumnType("geography (point, 4326)");
    b.HasIndex(s => s.Location).HasMethod("gist");
});
```

`4326` é o **SRID**: o número que diz em qual sistema de coordenadas os valores estão. O 4326 é o do GPS, em graus de longitude e latitude.

### Erro 1: a ordem é longitude, latitude

`Point` recebe `x, y`. Em um mapa, x é a **longitude**, e as pessoas dizem "latitude e longitude":

```csharp
static Point At(double latitude, double longitude) => new(longitude, latitude) { SRID = 4326 };
```

| | Distância até Lisboa |
|---|---|
| Porto, correto | 273,9 km |
| Lisboa com os valores trocados | 7.251,7 km |

Nenhum erro: o ponto trocado é um lugar válido, no meio do oceano Índico. O banco também não protege você de valores impossíveis. Um ponto com longitude 200 e latitude 95 foi aceito e gravado como `POINT (-160 85)`. Valide na entrada, e crie pontos em um método só, com parâmetros nomeados.

### Erro 2: distância em graus

| Onde | Lisboa ao Porto |
|---|---|
| `lisboa.Distance(porto)` em memória (NTS) | 2,4885 |
| coluna `geometry (point, 4326)` | 2,4885 |
| coluna `geography (point, 4326)` | **273.900 metros** |

`geometry` trata os valores como um plano, então o resultado sai na unidade das coordenadas: graus, que não são uma distância. Um grau de longitude mede 111 km no equador e zero no polo. `geography` calcula sobre o globo, em metros.

O NTS em memória é sempre plano. A mesma expressão LINQ dá metros no banco e graus depois de um `ToList()`. Calcule a distância **na consulta**:

```csharp
var shops = await db.Shops
    .Select(s => new { s.Name, Meters = s.Location.Distance(here) })
    .ToListAsync();
```

### Erro 3: a consulta que ignora o índice

300.000 pontos, com um índice GiST na coluna, procurando os que estão a até 5 km:

```csharp
db.Shops.Where(s => s.Location.Distance(here) <= 5000)          // 1.248 ms
db.Shops.Where(s => s.Location.IsWithinDistance(here, 5000))    //     3,6 ms
```

As duas devolveram as mesmas 7 linhas. A primeira vira `ST_Distance(...) <= 5000`, que calcula a distância até cada linha. A segunda vira `ST_DWithin(...)`, que usa o índice para descartar quase tudo.

O mesmo acontece com os 10 mais próximos:

```csharp
db.Shops.OrderBy(s => s.Location.Distance(here)).Take(10)                       // 1.077 ms
db.Shops.OrderBy(s => EF.Functions.DistanceKnn(s.Location, here)).Take(10)      //     3,1 ms
```

`DistanceKnn` vira o operador `<->`, que percorre o índice do mais próximo para fora. (Os tempos são de um laptop com o banco emulado. Olhe a proporção, e não o número absoluto.)

Confira com `ToQueryString()` ou com o log o que foi gerado, e com `EXPLAIN` se o índice foi usado.

### Áreas

```csharp
var zone = await db.Zones.FirstOrDefaultAsync(z => z.Area.Covers(point));
```

Um polígono é um anel fechado: o último ponto é igual ao primeiro. Em `geography`, o sentido dos pontos pode importar em alguns bancos (o SQL Server o usa para saber qual lado é o de dentro). Se "contém" devolve o resto do mundo, é isso.

### Enviar para o navegador

O `System.Text.Json` não sabe serializar bem um `Point`. Devolva um tipo seu com `latitude` e `longitude`, ou GeoJSON com o pacote `NetTopologySuite.IO.GeoJSON4STJ`. No GeoJSON, a ordem também é longitude, latitude.

## Trade-offs

- **`geography` ou `geometry`.** `geography` para pontos de GPS e distâncias em metros, em qualquer área. `geometry` com um sistema projetado local (em metros) é mais rápido e tem mais funções, e serve para uma cidade ou um país.
- **Duas colunas `decimal` podem bastar.** Para mostrar um marcador no mapa, sem buscar por distância, latitude e longitude em colunas comuns resolvem sem extensão.
- **Linha reta não é rota.** 5 km em linha reta podem ser 15 pela estrada. Use a consulta espacial para reduzir os candidatos, e um serviço de rotas para os poucos que sobrarem.
- **Localização é dado pessoal.** Guarde só a precisão necessária, e só pelo tempo necessário.

## Documentation Links

- [R-trees: A Dynamic Index Structure for Spatial Searching, Guttman, SIGMOD 1984](http://www-db.deis.unibo.it/courses/SI-LS/papers/Gut84.pdf) (paper)
- [Spatial data in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/spatial) (doc)
- [Spatial mapping with NetTopologySuite, Npgsql](https://www.npgsql.org/efcore/mapping/nts.html) (doc)
- [ST_DWithin, PostGIS](https://postgis.net/docs/ST_DWithin.html) (doc)

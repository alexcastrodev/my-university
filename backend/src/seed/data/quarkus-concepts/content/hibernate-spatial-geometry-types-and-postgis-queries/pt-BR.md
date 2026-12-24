---
version: 1.1
updatedAt: 2026-12-24
title: "Hibernate Spatial: Tipos de Geometria e Queries PostGIS"
summary: "Achar as lojas a até 50 km entre 300 mil levou 870 ms, e com o índice certo, 6 ms. Como usar mapas no Quarkus com PostGIS, e por que 500 não são 500 metros."
---
## Objective

"Quais lojas estão a até 5 km de mim?" O PostgreSQL responde isso com a extensão **PostGIS**, e o Hibernate sabe guardar um ponto do mapa:

```java
@Entity
public class Store {
    @Id @GeneratedValue Long id;
    String name;
    Point place;          // org.locationtech.jts.geom.Point
}
```

Com 300 mil lojas, busquei as que estão a até 50 km:

| | Tempo |
|---|---|
| Sem índice | 870 ms |
| Com um índice para lugares | **6,3 ms** |

Esta lição mostra como guardar, como buscar em **metros**, e três erros fáceis.

## Use Cases

- "Perto de mim": lojas, motoristas, casas à venda.
- Saber se um endereço está dentro de uma área de entrega.
- Guardar rotas.

## Deep Dive

Rodei tudo com Quarkus 4.0 e PostGIS 3.5. A imagem do PostGIS rodou em emulação na minha máquina, então olhe a diferença entre os tempos, e não cada um. Você precisa da dependência `hibernate-spatial` (`org.hibernate.orm`) e, no banco:

```sql
create extension if not exists postgis;
```

### Guardando um ponto

```java
static final GeometryFactory MAP = new GeometryFactory(new PrecisionModel(), 4326);

store.place = MAP.createPoint(new Coordinate(-8.6291, 41.1579));   // longitude, latitude
```

`4326` é o código das coordenadas do GPS. Ele se chama SRID.

### Erro 1: trocar a ordem

As pessoas dizem "latitude, longitude". Aqui é o contrário: **longitude primeiro**. Troquei a ordem em um ponto no Porto, e ele foi parar a 7.499 km. Nenhum erro apareceu.

### Erro 2: achar que o número é em metros

Em uma coluna comum, a distância vem em **graus**:

| Loja | `distance` | Em metros |
|---|---|---|
| Gaia | 0,022 | 2.119 |
| Lisboa | 2,49 | 273.925 |
| São Paulo | 75,04 | 8.168.605 |

Ou seja, buscar com "500" dá o planeta inteiro, e não 500 metros. Para usar metros, converta para `geography`:

```sql
select name from store
where st_dwithin(place::geography,
                 st_setsrid(st_makepoint(:lon, :lat), 4326)::geography,
                 5000)
```

É SQL nativo. No Quarkus, use `em.createNativeQuery`.

### Erro 3: esquecer o SRID

Com `new GeometryFactory()`, o SRID vira 0. Salvar **funcionou**, e só depois as consultas falharam: `Operation on mixed SRID geometries`. Tenha uma única `GeometryFactory` no projeto todo, como acima.

### O índice

```sql
create index on store using gist ((place::geography));
```

Ele deve ser na mesma expressão usada na busca. Com um índice só em `place`, o tempo ficou igual.

### Em JPQL

```java
select s.name from Store s where distance(s.place, :point) < 0.05
select s.name from Store s where within(s.place, :area) = true
```

As duas funcionam, em graus. Mas o `dwithin(...)` sozinho, que aparece em muitos exemplos, foi recusado por esta versão do Hibernate. Chame assim: `function('st_dwithin', s.place, :point, 0.05) = true`.

## Trade-offs

- **Você fica preso ao PostGIS**: trocar de banco vira um projeto.
- **O `geography` é mais caro de calcular**: em troca, a resposta vem em metros e certa no mundo todo.
- **Para poucos lugares, você não precisa disto**: com 200 lojas, duas colunas de número e uma conta em Java bastam.
- **Nos testes, use a imagem com PostGIS**: a imagem comum do PostgreSQL não tem a extensão.

## Documentation Links

- [Guia Hibernate ORM: seção Hibernate Spatial: guia do Quarkus](https://quarkus.io/guides/hibernate-orm) (doc)
- [Hibernate ORM User Guide: Spatial](https://docs.hibernate.org/orm/7.4/userguide/html_single/#spatial) (doc)

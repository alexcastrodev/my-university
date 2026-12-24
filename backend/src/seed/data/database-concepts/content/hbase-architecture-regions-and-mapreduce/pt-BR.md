---
version: 1.2
updatedAt: 2026-12-24
title: "Arquitetura do HBase: HMaster, Regions, RegionServers, e Integração com MapReduce"
summary: Como o HBase divide os dados em regiões, e por que a chave decide se a carga se espalha.
---
## Objective

Dividi uma tabela do HBase em quatro pedaços, para ter quatro vezes mais capacidade, e gravei 100.000 linhas com a data no começo da chave. **Todas caíram no mesmo pedaço.** Os outros receberam zero. Esta lição mostra como o HBase divide os dados, e por que a chave decide tudo.

## Use Cases

- Desenhar a chave de uma tabela que recebe muitos dados.
- Entender as partes de um grupo HBase.
- Processar uma tabela inteira com Spark ou MapReduce.

## Deep Dive

Rodei os exemplos com HBase 2.5, em uma máquina.

### Os pedaços

```mermaid
flowchart LR
    C["Aplicação"] -->|"1. onde está a chave?"| M["tabela hbase:meta"]
    C -->|"2. lê e grava<br/>direto"| R1["Servidor 1<br/>chaves até 3"]
    C --> R2["Servidor 2<br/>chaves de 3 em diante"]
    H["Master"] -.->|"distribui os pedaços"| R1
    H -.-> R2
    R1 --> D["HDFS ou S3"]
    R2 --> D
```

- **Region (região):** uma faixa de chaves, em ordem. É a unidade que se divide e se move.
- **RegionServer:** atende várias regiões. Cada região pertence a **um** servidor só.
- **Master:** distribui as regiões. Não está no caminho das leituras.
- **ZooKeeper:** diz quem está vivo.
- **HDFS ou S3:** guarda os arquivos, e faz as cópias.

Como cada chave tem um só dono, a leitura sempre vê a última escrita. O preço: se um servidor cai, as regiões dele ficam indisponíveis até o Master dá-las a outro, o que pode levar de segundos a alguns minutos. No Cassandra, qualquer cópia responderia. Veja `cassandra-beyond-relational-cap-theorem-tradeoffs`.

### A chave que dá errado

```mermaid
flowchart LR
    A["A chave começa pela data"] --> A1["100.000 escritas<br/>em um pedaço"]
    A --> A2["0 nos outros"]
    B["A chave começa com 0 a 9"] --> B1["30.000"]
    B --> B2["30.000"]
    B --> B3["30.000"]
    B --> B4["10.000"]
```

```ruby
create 'events', 'd', SPLITS => ['3', '6', '9']
```

Quatro regiões. Com a chave `2026-12-24-0000001`, as linhas novas são sempre vizinhas, e um só servidor trabalha. Colocando um dígito na frente (`7-2026-12-24-0000007`), elas se espalharam.

Esse dígito se chama *salt* (sal). O preço está na leitura: para buscar um dia, você faz dez buscas, uma por dígito, e junta.

| Chave | Espalha? | Lê uma faixa? |
|---|---|---|
| Data primeiro | não | fácil |
| Sal + data | sim | em 10 buscas |
| Sensor + data | sim, com muitos sensores | fácil, dentro de um sensor |

A última é a melhor quando cabe: comece com **quem**, e termine com **quando**.

### Divisão

Quando uma região cresce (10 GB por padrão), ela se divide sozinha. Você também pode pedir: `split 'events', '2026-12-24-0050000'` criou a segunda em segundos, sem copiar os dados.

Uma tabela nova tem **uma** região: tudo vai para um servidor até a primeira divisão. Por isso, antes de uma carga grande, crie-a já dividida, com `SPLITS`.

### Processar a tabela inteira

Um programa lê cada região em paralelo, perto dos dados. É o que o MapReduce fazia, e o que o Spark faz hoje, com o projeto `hbase-connectors`. Em um relatório, prefira ler um *snapshot*: não disputa com os usuários.

## Trade-offs

- **É muita coisa para operar:** HBase, ZooKeeper e HDFS. Faz sentido para quem já tem Hadoop, ou como serviço: o Bigtable tem o mesmo modelo.
- **Muitas empresas saíram dele.** Para um projeto novo, compare antes com Cassandra, DynamoDB e Bigtable.

## Documentation Links

- [Luc Perkins, Eric Redmond, and Jim R. Wilson, "Seven Databases in Seven Weeks", 2nd Edition (Pragmatic Bookshelf, 2018), Chapter 3, "HBase", Day 2: "Working with Big Data", p. 67-82](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) - doc
- [Apache HBase Reference Guide, Architecture (Regions, RegionServers, Master, ZooKeeper)](https://hbase.apache.org/book.html#architecture) - doc
- [Apache HBase Reference Guide, Catalog Tables (hbase:meta)](https://hbase.apache.org/docs/architecture/catalog-tables/) - doc
- [Apache HBase Reference Guide, HBase and MapReduce](https://hbase.apache.org/docs/mapreduce/) - doc
- [Apache HBase Reference Guide, HBase and Spark](https://hbase.apache.org/docs/spark/) - doc
- [Apache HBase-Connectors project (apache/hbase-connectors)](https://github.com/apache/hbase-connectors) - doc
- [Apache HBase Releases](https://github.com/apache/hbase/releases) - doc

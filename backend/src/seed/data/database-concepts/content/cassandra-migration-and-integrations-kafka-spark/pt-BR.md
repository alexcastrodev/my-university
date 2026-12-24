---
version: 1.1
updatedAt: 2026-12-24
title: "Migrando para o Cassandra e Integrando com Kafka e Spark"
summary: Como passar de um banco relacional para o Cassandra sem parar, e o uso de Kafka e Spark.
---
## Objective

Passar de um banco relacional para o Cassandra não é copiar as tabelas: é desenhar de novo. E quase sempre outras ferramentas trabalham ao lado, como o Kafka para receber dados, e o Spark para relatórios. Esta lição mostra a ordem de uma migração sem parar, e o que cada integração exige.

## Use Cases

- Planejar a saída de um banco que não aguenta mais as escritas.
- Mandar eventos do Kafka para o Cassandra.
- Fazer um relatório sobre dados no Cassandra.

## Deep Dive

Os comandos de carga eu testei com Cassandra 5.0. As integrações seguem a documentação de cada projeto.

### Antes: é necessário?

Uma migração custa meses. Esgote primeiro os índices, uma máquina maior, partições e cópias de leitura. Saia quando o limite é de **escrita**, ou de estar em várias regiões.

### 1. Desenhe de novo

Liste as buscas, e faça uma tabela para cada. Três tabelas com `JOIN` podem virar cinco, com dados repetidos. O que era um relatório com filtros livres **não vai**: fica no relacional, ou vai para uma ferramenta de análise.

### 2. Mude sem parar

```mermaid
flowchart LR
    A["Aplicação"] -->|"1. grava nos dois"| O["Banco antigo"]
    A -->|"1. grava nos dois"| N["Cassandra"]
    O -->|"2. copia o passado"| N
    N -->|"3. compara, depois lê aqui"| A
```

1. **Grave nos dois.** O antigo continua sendo o certo. Um erro no novo vai para um log, e não para o usuário.
2. **Copie o passado.** Use a **data original** nas escritas:

```sql
INSERT INTO app.users (email, name)
VALUES ('ana@example.com', 'Ana') USING TIMESTAMP 1766534400000000;
```

Este é o detalhe que salva a migração. Sem ele, a cópia velha chega depois, tem a data mais recente, e **passa por cima** da mudança que o usuário acabou de fazer. Com ele, a mais recente ganha, em qualquer ordem.

3. **Compare.** Leia dos dois, responda com o antigo, e registre as diferenças, por semanas.
4. **Troque a leitura**, e depois desligue o antigo.

Para carregar um arquivo:

| Quantidade | Ferramenta |
|---|---|
| Até um ou dois milhões de linhas | `COPY ... FROM` no `cqlsh` |
| Mais | DSBulk, ou um job do Spark |

O `COPY` carregou as minhas 50.000 linhas em 1,1 segundo.

### Kafka

| Sentido | Como |
|---|---|
| Kafka para o Cassandra | um *sink connector* do Kafka Connect |
| Cassandra para o Kafka | CDC, com o Debezium |

O primeiro é simples, e combina bem: se uma mensagem chega duas vezes, gravar a mesma linha de novo não muda nada. Mas não use com contadores.

O segundo é mais difícil: cada mudança aparece uma vez **por cópia**, e precisa ser filtrada. Se puder, faça a aplicação mandar primeiro para o Kafka, e deixe o Cassandra ser um dos leitores.

### Spark

O Cassandra não soma nem agrupa bem. O Spark lê todos os nós em paralelo e faz a conta. Crie um **segundo data center** só para isso, com as próprias cópias: o relatório não disputa com os usuários.

Para um time pequeno, exportar uma vez por dia para arquivos Parquet, e usar DuckDB ou um serviço da nuvem, é bem mais simples.

## Trade-offs

- **Gravar nos dois pode falhar em um.** A comparação não é opcional.
- **Mantenha o caminho de volta** até o fim: continue gravando no antigo por algumas semanas depois da troca.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 15, "Migrating and Integrating"](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [DataStax Kafka Sink Connector, GitHub repository (datastax/kafka-sink)](https://github.com/datastax/kafka-sink) - doc
- [DataStax Apache Kafka Connector, Confluent Hub listing](https://www.confluent.io/hub/datastax/kafka-connect-cassandra-sink) - doc
- [Apache Cassandra Spark Connector, GitHub repository (apache/cassandra-spark-connector)](https://github.com/apache/cassandra-spark-connector) - doc
- [Debezium Connector for Cassandra, documentation](https://debezium.io/documentation/reference/stable/connectors/cassandra.html) - doc
- [Apache Cassandra Documentation, Change Data Capture (CDC)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/cdc.html) - doc
- [Apache Kafka Documentation, Kafka Connect](https://kafka.apache.org/documentation/#connect) - doc

---
version: 1.1
updatedAt: 2026-12-24
title: "Caminho de Leitura, Last-Write-Wins e Read Repair no Cassandra"
summary: Como o Cassandra lê e corrige cópias atrasadas, e a linha apagada que voltou sem o reparo.
---
## Objective

Um nó ficou fora por alguns segundos, e voltou sem uma parte dos dados. Quem corrige? O Cassandra tem três mecanismos, e um deles depende de você. No meu teste, sem o terceiro, um dado **apagado** voltou. Esta lição mostra como uma leitura funciona, e por que o reparo é obrigatório.

## Use Cases

- Entender por que uma leitura está lenta.
- Agendar o reparo de um grupo.
- Explicar uma linha apagada que reapareceu.

## Deep Dive

Rodei tudo com Cassandra 5.0 e três nós.

### Uma leitura

```mermaid
sequenceDiagram
    participant A as Aplicação
    participant C as Coordenador
    participant N1 as Nó 1
    participant N3 as Nó 3
    A->>C: lê com QUORUM
    C->>N1: mande os dados
    C->>N3: mande só um resumo
    N3-->>C: o resumo é diferente
    C->>N3: mande os dados também
    C->>N3: aqui está o valor mais recente
    C-->>A: o valor mais recente
```

O coordenador pede os dados a um nó, e aos outros só um resumo. Se eles concordam, responde. Se não, compara as datas, devolve o mais recente e corrige o atrasado.

Dentro de cada nó, a linha pode estar dividida em vários arquivos (*SSTables*). Ele junta a memória e os arquivos. Para não abrir todos, cada um tem um filtro que diz "aqui com certeza não". Por isso ler custa mais que gravar, e piora com muitos arquivos.

### As três correções

**1. Hints.** Quando um nó está fora, o coordenador guarda um bilhete com o que ele perdeu, e entrega quando ele volta. Parei um nó, gravei, e quando ele voltou estava tudo lá. Os bilhetes valem por 3 horas: se ele fica fora mais tempo, não bastam.

**2. Correção ao ler.** Desliguei os hints, e repeti:

| Lendo pelo nó que estava atrasado | Achou |
|---|---|
| Com `ONE` | 1 de 8 |
| Uma vez com `QUORUM` | o valor certo |
| Com `ONE`, depois | **8 de 8** |

Mas só corrige o que alguém lê.

**3. Reparo.** Compara tudo, e copia o que falta:

```bash
nodetool repair -pr app
```

Um nó tinha perdido 200 escritas: ele tinha 4 linhas, e depois 204.

### O dado apagado que voltou

1. Um nó parou.
2. Apaguei uma linha. Os dois vivos gravaram a marca de exclusão.
3. O prazo da marca passou, e ela foi removida do disco.
4. O nó voltou, ainda com a linha antiga.

```text
 id | v
----+-------
  1 | alive
```

A linha **voltou**, em todas as leituras. Os dois não sabiam que ela tinha sido apagada: para eles, era um dado novo.

Esse prazo é o `gc_grace_seconds`, 10 dias por padrão (usei 5 segundos). Daí a regra:

- Rode o `repair` em todos os nós **pelo menos uma vez a cada 10 dias**. Uma vez por semana é comum.
- Um nó que ficou fora mais de 10 dias não volta: apague os dados dele e faça-o entrar como novo.

Ferramentas como o Cassandra Reaper fazem isso por agenda, em partes pequenas.

## Trade-offs

- **O reparo usa disco e rede.** Rode fora do pico, um nó por vez.
- **Sem exclusões nem TTL,** o risco do dado que volta não existe, mas a diferença entre as cópias, sim.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 9, "Writing and Reading Data" (Reading), p. 305-328](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, Reads](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#reads) - doc
- [Apache Cassandra Documentation, Read Repair](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#read-repair) - doc
- [Apache Cassandra Documentation, Read Repair (table read_repair option, monotonic quorum reads)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/read_repair.html) - doc
- [Apache Cassandra Documentation, cassandra.yaml configuration (read_request_timeout)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) - doc
- [Apache Cassandra Documentation, CQL SELECT statement and WHERE restrictions](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/dml.html#select-statement) - doc
- [DataStax Java Driver, Paging](https://docs.datastax.com/en/developer/java-driver/latest/manual/core/paging/) - doc
- [CASSANDRA-13910, Remove read_repair_chance / dclocal_read_repair_chance](https://issues.apache.org/jira/browse/CASSANDRA-13910) - doc

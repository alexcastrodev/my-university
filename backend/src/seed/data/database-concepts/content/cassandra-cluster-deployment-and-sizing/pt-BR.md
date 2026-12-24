---
version: 1.1
updatedAt: 2026-12-24
title: "Planejando uma Implantação de Cluster Cassandra: Topologia, Dimensionamento e Hardware"
summary: De quantos servidores um Cassandra precisa: a conta por disco, por tráfego e por falha.
---
## Objective

De quantos servidores o seu Cassandra precisa? A resposta vem de três contas: disco, tráfego e falha. Esta lição faz as três com um exemplo, e mostra a configuração que não deve ficar para depois.

## Use Cases

- Estimar o custo antes de decidir pelo Cassandra.
- Montar o primeiro grupo em produção.
- Preparar um segundo data center.

## Deep Dive

O comportamento nas falhas eu testei com Cassandra 5.0 e três nós. As recomendações de máquina vêm da documentação.

### 1. Pelo disco

Exemplo: 2 TB de dados, antes das cópias.

| Passo | Conta | Resultado |
|---|---|---|
| Com 3 cópias | 2 × 3 | 6 TB |
| Com metade do disco livre | 6 × 2 | 12 TB |
| Com 2 TB de disco por nó | 12 ÷ 2 | **6 nós** |

A compressão ajuda, mas depende dos seus dados: os meus, de textos repetidos, foram a 15%. Meça com uma amostra, e não conte com isso antes.

Mantenha até 1 ou 2 TB de dados por nó. Com mais, trocar um nó que quebrou leva dias.

### 2. Pelo tráfego

Não há um número que sirva para todos. Rode o teste que vem com ele, o `cassandra-stress`, com a **sua** tabela, em um grupo igual ao de produção. Dobre os nós, e veja se a capacidade dobra.

### 3. Pela falha

| Nós (RF 3) | Um cai | Dois caem |
|---|---|---|
| 3 | `QUORUM` funciona | para |
| 6, em 3 zonas | funciona | funciona, se estão na mesma zona |

Comece com **três nós, em três zonas**, e cresça em grupos de três.

Com só três, você não pode retirar um e manter três cópias. Tentei, e ele recusou:

```text
Not enough live nodes to maintain replication factor
```

### A máquina

| | Produção |
|---|---|
| Memória | 32 GB ou mais |
| CPU | 8 núcleos ou mais |
| Disco | SSD local (NVMe). Nunca uma pasta de rede |
| Rede | os nós próximos entre si, em uma rede privada |

### As cópias

```sql
CREATE KEYSPACE app WITH replication = {
  'class': 'NetworkTopologyStrategy', 'lisbon': 3, 'dublin': 3
};
```

Dois data centers, três cópias em cada. A aplicação usa `LOCAL_QUORUM`, e só fala com o mais próximo. Se um inteiro cai, aponte para o outro.

Ao aumentar o número de cópias, o Cassandra avisa: **rode um reparo completo depois**. Sem isso, as cópias novas ficam vazias.

Faça o mesmo com o keyspace `system_auth`, onde ficam os usuários: com uma só cópia, um nó fora impede o login.

### Portas

| Porta | Quem precisa |
|---|---|
| 9042 | a sua aplicação |
| 7000, 7001 | só os outros nós |
| 7199 | só a própria máquina: dá controle total |

Nenhuma delas na internet.

## Trade-offs

- **No Kubernetes,** use o K8ssandra, que cuida dos reparos e das cópias. Não é mais simples que uma máquina: é mais automático.
- **Sem um time para operar,** considere um serviço gerenciado: Astra DB, Amazon Keyspaces ou Azure.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 10, "Configuring and Deploying Cassandra" (Planning a Cluster Deployment through Network)](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, Hardware Choices](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/hardware.html) - doc
- [DataStax Documentation, Capacity Planning and Hardware Selection](https://docs.datastax.com/en/planning/oss/capacity-planning.html) - doc
- [Apache Cassandra Documentation, Data Replication (SimpleStrategy and NetworkTopologyStrategy)](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html) - doc
- [Apache Cassandra 5.0, Trie Memtables and Trie-Indexed SSTables](https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Features-Trie-Memtables-and-Trie-Indexed-SSTables.html) - doc
- [CASSANDRA-13701, Lower default num_tokens](https://issues.apache.org/jira/browse/CASSANDRA-13701) - doc

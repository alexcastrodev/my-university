---
version: 1.1
updatedAt: 2026-12-24
title: "Redis Sentinel para Alta Disponibilidade"
summary: Troca automática com o Redis Sentinel em 6,5 segundos, e uma escrita confirmada que sumiu depois de um isolamento.
---
## Objective

O Sentinel vigia um Redis e as réplicas dele, e promove uma quando o principal cai. No meu teste, isso levou 6,5 segundos. Mas houve também uma escrita que o Redis confirmou com `OK` e que **sumiu** depois. Esta lição mostra as duas coisas e a configuração que reduz a perda.

## Use Cases

- Ter troca automática sem precisar de um cluster.
- Conectar a aplicação de um jeito que ela ache o novo principal.
- Saber o que você pode perder em uma falha.

## Deep Dive

Rodei tudo com Redis 8.12, com um principal, duas réplicas e três Sentinels.

```mermaid
flowchart TB
    S1["Sentinel 1"] --- S2["Sentinel 2"]
    S2 --- S3["Sentinel 3"]
    S1 --- S3
    S1 -.->|"vigia"| P[("principal")]
    P -->|"copia"| R1[("réplica 1")]
    P --> R2[("réplica 2")]
    A["Aplicação"] -->|"1"| S2
    A -->|"2"| P
```

### Configurar

Um arquivo para cada Sentinel:

```ini
sentinel monitor app 10.0.0.1 6379 2
sentinel down-after-milliseconds app 5000
sentinel failover-timeout app 60000
sentinel parallel-syncs app 1
```

O `2` do final é quantos precisam concordar que o principal caiu. Para a troca, também é preciso uma maioria: com três Sentinels, dois. Coloque-os em **três máquinas diferentes**. Confira com:

```bash
redis-cli -p 26379 SENTINEL CKQUORUM app
```

O Sentinel escreve no próprio arquivo, então precisa de permissão, e o arquivo deve ficar em um volume.

### A aplicação pergunta ao Sentinel

Nunca escreva o endereço do principal na aplicação. Ela pergunta:

```text
SENTINEL GET-MASTER-ADDR-BY-NAME app
```

As bibliotecas fazem isso: você dá a lista de Sentinels e o nome `app`. No Spring, `spring.data.redis.sentinel.master` e `spring.data.redis.sentinel.nodes`.

### O principal morre

Com um programa escrevendo o tempo todo, matei o principal. Foram **6,5 segundos** sem escrever: 5 de espera (`down-after-milliseconds`), e o resto de votação e promoção. O padrão é 30 segundos. Um valor muito baixo causa trocas por qualquer pausa.

### O principal fica isolado

Este é pior. Cortei a rede do principal e escrevi nele por dentro:

| Momento | Principal isolado |
|---|---|
| 1 s depois do corte | o `SET` responde OK |
| 6 s | o `SET` responde OK |
| 14 s | o `SET` responde OK, e já existe **outro principal** |
| a rede volta | vira réplica, e copia tudo do novo |
| a chave escrita no começo | **sumiu** |

Um cliente que ficou daquele lado recebeu `OK` para um dado que não existe mais.

### Reduza a janela

```ini
min-replicas-to-write 1
min-replicas-max-lag 3
```

O principal só aceita escritas se pelo menos uma réplica deu sinal nos últimos 3 segundos. Com isso, no mesmo teste:

```text
NOREPLICAS Not enough good replicas to write.
```

A escrita depois de 1 segundo ainda foi aceita, e uma assim se perde. A de 6 segundos foi recusada. A janela passou de "até alguém perceber" para **cerca de 3 segundos**. Por padrão, isso vem desligado.

O preço: com todas as réplicas paradas, o principal também para de aceitar escritas.

### Sentinel ou cluster?

| | Sentinel | Cluster |
|---|---|---|
| Dados em um servidor | sim | divididos |
| Comandos com várias chaves | sem limites | só no mesmo slot |
| Mínimo de máquinas | 3 | 6 servidores, ou 3 máquinas com 2 cada |

Se os dados cabem em uma máquina, use o Sentinel.

## Trade-offs

- **Ele nunca garante perda zero.** Se uma escrita confirmada não pode sumir, use um banco relacional.
- **Com containers, cuidado com os endereços.** Se o IP muda, o Sentinel perde o servidor. Use nomes ou IPs fixos.
- **Em um serviço gerenciado, isso já costuma vir pronto.**

## Documentation Links

- [Vinicius Da Silva, Henrique Cassela, Adhitya Rachman Nugraha, Naga Venkata Sudheer Yaramada, "Redis Essentials" (Packt Publishing, 2015), Chapter 9, "Redis Cluster and Redis Sentinel (Collective Intelligence)", section "Redis Sentinel", p. 169-176] - doc
- [Redis Documentation: High availability with Redis Sentinel](https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/) - doc
- [Redis Documentation: Sentinel clients guidelines](https://redis.io/docs/latest/develop/reference/sentinel-clients) - doc
- [Redis Documentation: Scale with Redis Cluster](https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/) - doc

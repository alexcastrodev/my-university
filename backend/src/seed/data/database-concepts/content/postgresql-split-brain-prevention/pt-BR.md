---
version: 1.1
updatedAt: 2026-12-24
title: "Prevenção de Split-Brain no PostgreSQL: Fencing, STONITH e SMITH"
summary: Dois principais aceitando escritas ao mesmo tempo: a situação provocada sem e com proteção, segundo a segundo.
---
## Objective

Dois servidores aceitando escritas ao mesmo tempo é o que se chama de split brain. Cada um recebe uma parte dos pedidos, e não há um jeito automático de juntá-los depois. Esta lição provoca a situação duas vezes, sem e com proteção, e mostra os tempos medidos.

## Use Cases

- Entender por que promover uma réplica à mão é perigoso.
- Verificar se o seu cluster isola o principal antigo.
- Saber o que fazer se já aconteceu.

## Deep Dive

Testei com PostgreSQL 17.

### Sem proteção

Promovi a réplica com `pg_promote()`, com o principal ainda ligado. Levou 100 ms, e **os dois aceitaram escritas**. A linha que escrevi no antigo nunca chegou ao novo. Nenhum erro, de nenhum lado.

O mesmo acontece quando o servidor antigo volta sozinho depois de uma falha: ele não sabe que foi substituído.

### Com o Patroni

Cortei a rede do principal e tentei escrever nele por dentro, em intervalos regulares:

| Tempo depois do corte | p1 isolado | O outro lado |
|---|---|---|
| 5 s | aceita escritas | ainda espera |
| 15 s | aceita escritas | ainda espera |
| 25 s | **não aceita mais** | ainda espera |
| 35 s | não aceita | **o p2 é o principal** |

Em nenhuma das verificações os dois aceitaram ao mesmo tempo. A ordem é o que protege: primeiro o antigo para, e só depois o novo começa.

```mermaid
sequenceDiagram
    participant P1 as p1 (principal)
    participant E as etcd
    participant P2 as p2

    P1-xE: rede cortada
    P1->>P1: tenta renovar a chave
    P1->>P1: não consegue: para de aceitar escritas
    E->>E: a chave vence (30 s)
    P2->>E: pega a chave e é promovido
```

Quando a rede voltou, o p1 voltou como réplica, sozinho.

Repare nos 15 segundos em que o p1 ainda aceitou escritas. Elas foram confirmadas e podem não ter chegado a nenhuma réplica. Para não perdê-las, ligue o `synchronous_mode`: o principal só confirma com uma cópia em outro servidor.

### E se o próprio Patroni travar?

Se o processo para, ninguém desliga o PostgreSQL. Para isso existe o **watchdog**: um dispositivo do Linux que reinicia a máquina se não for avisado com regularidade.

```yaml
watchdog:
  mode: required
  device: /dev/watchdog
  safety_margin: 5
```

Com `required`, um servidor sem watchdog não pode ser principal. É o equivalente ao "corte a energia do outro" (STONITH) de clusters mais antigos.

### Regras sem uma ferramenta

Se você promove à mão:

1. **Desligue o antigo primeiro,** e confirme. Se não consegue alcançá-lo, corte a rede ou o disco pelo painel do provedor.
2. Desabilite o início automático: `systemctl disable postgresql`.
3. Só então promova.
4. Traga o antigo de volta só como réplica, com `pg_rewind`.

Com o Patroni, desabilite também o serviço do PostgreSQL no sistema: só o Patroni pode iniciá-lo.

### Se já aconteceu

Pare as escritas nos **dois**. Copie os dois antes de qualquer coisa. Escolha um como o certo e procure as linhas diferentes no outro, pela data de criação e pelos ids. Elas precisam ser reinseridas à mão, com alguém do negócio. O `pg_rewind` **apaga** essas linhas: não o rode antes de copiar.

## Trade-offs

- **A proteção custa tempo.** Reduzir o `ttl` acelera a troca, mas uma rede lenta pode causar trocas sem necessidade.
- **Preferir parar é uma escolha.** Para dinheiro e estoque, é a certa.
- **Teste cortando a rede,** e não só desligando o servidor. São falhas diferentes.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 1, "Architectural Considerations", recipe "Preventing split brain", p. 31-33] - doc
- [PostgreSQL Documentation: High Availability, Load Balancing, and Replication](https://www.postgresql.org/docs/current/warm-standby.html) - doc
- [Patroni Documentation: Watchdog (automated self-fencing)](https://patroni.readthedocs.io/en/latest/watchdog.html) - doc
- [Patroni Documentation: FAQ (Postgres must be managed exclusively by Patroni)](https://patroni.readthedocs.io/en/latest/faq.html) - doc
- [ClusterLabs PAF: Fencing (PDU/STONITH vs. watchdog fencing in Pacemaker)](https://clusterlabs.github.io/PAF/fencing.html) - doc

---
version: 1.1
updatedAt: 2026-12-24
title: "Design de SLA no PostgreSQL: Definindo Downtime Aceitável"
summary: O que 99,9% e 99,99% significam em minutos, como medir a disponibilidade de fora e como usar o orçamento de erro.
---
## Objective

"O sistema precisa estar disponível 99,99% do tempo" soa bem, até você fazer a conta: são 4 minutos por mês. Esta lição transforma porcentagens em minutos, mostra como medir e ajuda a escolher um número que você consiga cumprir.

## Use Cases

- Combinar com o negócio um número de disponibilidade.
- Decidir se uma manutenção cabe no mês.
- Medir o que o usuário recebeu de verdade.

## Deep Dive

### Em minutos

| Meta | Por mês (30 dias) | Por ano |
|---|---|---|
| 99% | 7 h 12 min | 3 dias e 15 h |
| 99,9% | 43 min | 8 h 46 min |
| 99,95% | 22 min | 4 h 23 min |
| 99,99% | **4 min 19 s** | 53 min |
| 99,999% | 26 s | 5 min |

Compare com eventos reais. Uma troca automática depois de uma falha levou 23 segundos no meu teste com o Patroni: com 99,99%, cabem 11 delas no mês. Com 99,999%, cabe **uma**. Uma falha que espera alguém acordar já consome o mês dos 99,99%.

### As partes se multiplicam

Se a aplicação depende de três serviços, cada um com 99,9%, o total é 99,9% × 99,9% × 99,9% = **99,7%**. São 2 h 9 min por mês, e não 43 minutos. Não dá para prometer mais do que o seu provedor de nuvem garante a você, sem ter um segundo caminho.

### Três siglas

| | O que é | Exemplo |
|---|---|---|
| SLI | o que você mede | % de pedidos respondidos em menos de 1 s |
| SLO | a sua meta interna | 99,9% por mês |
| SLA | o contrato, com multa | 99,5% por mês |

Deixe o SLA abaixo do SLO. O espaço entre eles é o seu tempo para reagir.

### Meça de fora

O banco não registra que estava desligado. Um programa em outro lugar, fazendo o mesmo caminho do usuário a cada minuto, registra:

```sql
create table probe (
  at timestamptz primary key default now(),
  ok boolean not null,
  ms int not null
);

select round(100.0 * count(*) filter (where ok and ms < 1000) / count(*), 3) as available
from probe
where at >= now() - interval '30 days';
```

Guarde a medição em outro banco. E conte a lentidão como falha: para quem espera 30 segundos, o sistema está fora.

### O orçamento de erro

Com 99,9%, você tem 43 minutos por mês para **gastar**. Isso serve para decidir:

- sobra bastante: atualize, teste a troca de servidores, lance funções;
- acabou: só correções, até o mês virar.

Uma meta sempre superada com muita folga também diz algo: talvez você esteja pagando por mais do que precisa.

### E a manutenção?

Decida, por escrito, se a parada planejada conta. Para o usuário, é a mesma coisa. Se você consegue fazer a troca em 1,4 segundo, é mais simples contar tudo.

## Trade-offs

- **Cada nove custa muito mais que o anterior.** De 99,9% para 99,99%, a reação manual deixa de ser uma opção.
- **Uma média esconde a hora.** Dez minutos no domingo de manhã e dez minutos na Black Friday são o mesmo número.
- **Comece medindo um mês,** e só depois prometa.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 3, "Minimizing Downtime", recipe "Determining acceptable losses", p. 88-90] - doc
- [Google SRE Book: Service Level Objectives](https://sre.google/sre-book/service-level-objectives/) - doc
- [Google SRE Workbook: Implementing SLOs (error budgets)](https://sre.google/workbook/implementing-slos/) - doc
- [AWS: Amazon RDS Service Level Agreement](https://aws.amazon.com/rds/sla/) - doc
- [Google Cloud: Cloud SQL Service Level Agreement](https://cloud.google.com/sql/sla) - doc
- [AWS Documentation: Maintaining a DB instance (Multi-AZ standby-first patching + automatic failover)](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_UpgradeDBInstance.Maintenance.html) - doc

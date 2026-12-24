---
version: 1.1
updatedAt: 2026-12-24
title: "Kernel Tuning do PostgreSQL para Disponibilidade: Dirty Pages, Swappiness e THP"
summary: As configurações do Linux que evitam paradas repentinas do PostgreSQL, e quais dos guias antigos você pode ignorar.
---
## Objective

O Linux vem configurado para uso geral. Em um servidor só para o banco, algumas configurações evitam paradas repentinas: o sistema matar o PostgreSQL por falta de memória, e pausas ao escrever tudo no disco de uma vez. Esta lição mostra quais ainda fazem sentido hoje e quais você pode ignorar.

## Use Cases

- Preparar uma máquina Linux para o PostgreSQL.
- Entender por que todas as conexões caíram ao mesmo tempo.
- Revisar uma configuração antiga copiada da internet.

## Deep Dive

### O que acontece quando o Linux mata um processo

Quando a memória acaba, o Linux escolhe um processo e o mata. Matei **uma** conexão com `kill -9`, e todas as outras caíram:

```text
server process (PID 109) was terminated by signal 9: Killed
all server processes terminated; reinitializing
```

O PostgreSQL faz isso de propósito, porque a memória compartilhada pode ter sido danificada. O meu teste voltou em menos de 0,1 segundo. Um servidor movimentado precisa refazer as mudanças desde o último checkpoint, e isso pode levar minutos.

### As configurações

```ini
# /etc/sysctl.d/30-postgresql.conf
vm.swappiness = 1
vm.overcommit_memory = 2
vm.overcommit_ratio = 80
# 64 MB e 512 MB
vm.dirty_background_bytes = 67108864
vm.dirty_bytes = 536870912
# para shared_buffers = 4GB, veja abaixo
vm.nr_hugepages = 2200
```

Aplique com `sysctl --system`.

| Configuração | Por quê |
|---|---|
| `swappiness` | o padrão 60 pode levar a memória do banco para o disco |
| `overcommit_memory = 2` | o Linux recusa o pedido, e só **aquela consulta** falha, em vez de matar um processo |
| `dirty_*_bytes` | o padrão é uma porcentagem: com 256 GB, 10% são uma onda de 25 GB indo para o disco |

O `overcommit_memory = 2` é só para uma máquina **dedicada** ao banco. Com outros programas, eles podem não conseguir iniciar. Em um container, o que vale é o limite de memória dele: deixe folga acima do `shared_buffers`.

### Huge pages

Com muita memória, o Linux gasta tempo para achar cada pedaço de 4 kB. Com páginas de 2 MB, a lista fica muito menor. O próprio PostgreSQL diz quantas reservar, com o servidor parado:

```bash
postgres -D /data -C shared_memory_size_in_huge_pages
```

| `shared_buffers` | Páginas de 2 MB |
|---|---|
| 128 MB | 72 |
| 4 GB | 2123 |
| 16 GB | 8408 |

Coloque o número, com uma pequena folga, em `vm.nr_hugepages`. Com `huge_pages = on`, o PostgreSQL se recusa a iniciar se elas faltarem; com `try`, o padrão, ele continua sem elas e não avisa.

Isso costuma valer a pena a partir de uns 8 GB de `shared_buffers`.

### Transparent huge pages são outra coisa

O Linux também tenta juntar páginas sozinho, e isso pode causar pausas. A documentação do PostgreSQL desaconselha. Veja o valor atual e mude para `madvise` ou `never`:

```bash
cat /sys/kernel/mm/transparent_hugepage/enabled
# para manter: transparent_hugepage=madvise na linha do kernel, no boot
```

### O que ignorar em guias antigos

- **`kernel.sched_migration_cost_ns`:** não existe mais no `sysctl` em kernels recentes. No meu, 7.0, ele não aparece.
- **`vm.zone_reclaim_mode = 0`:** é o padrão há mais de dez anos.
- **`kernel.shmmax` e `shmall`:** não são necessários desde o PostgreSQL 9.3.

## Trade-offs

- **Meça antes e depois.** Corrigir uma consulta quase sempre vale mais que qualquer configuração daqui.
- **Em um serviço gerenciado, você não tem acesso a isso,** e não precisa.
- **Guarde o arquivo no repositório,** com o motivo de cada linha. Daqui a dois anos, ninguém vai lembrar.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 3, "Minimizing Downtime", recipe "Applying bonus kernel tweaks", p. 132-136] - doc
- [PostgreSQL Documentation: Resource Consumption (huge_pages parameter, THP discouraged)](https://www.postgresql.org/docs/current/runtime-config-resource.html) - doc
- [PostgreSQL Documentation: Managing Kernel Resources](https://www.postgresql.org/docs/current/kernel-resources.html) - doc
- [Linux Kernel Documentation: Transparent Hugepage Support](https://www.kernel.org/doc/html/latest/admin-guide/mm/transhuge.html) - doc
- [Red Hat Enterprise Linux 9 Documentation: Configuring Transparent Huge Pages](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/9/html/monitoring_and_managing_system_status_and_performance/configuring-huge-pages_monitoring-and-managing-system-status-and-performance) - doc

---
version: 1.0
updatedAt: 2026-12-23
title: "Erasure coding: durabilidade sem três cópias"
description: "Três cópias ocupam 3 vezes o espaço e sobrevivem à perda de 2. Um código 6+3 ocupa 1,5 e sobrevive à perda de 3. Como funciona, começando por um XOR, e o preço que aparece na hora do reparo."
difficulty: Advanced
readingTime: 11
tags:
  - Armazenamento
  - Durabilidade
  - Replicação
  - Custo
prerequisites: []
related:
  - label: "Object Storage and the Direct-Upload Pattern"
    slug: object-storage-and-direct-upload
  - label: "Single-Leader Replication"
    slug: single-leader-replication
  - label: "Merkle Trees: Hash Trees for Efficient Verification and Anti-Entropy"
    slug: merkle-trees
---

## Visão Geral

Em um sistema grande, discos morrem todo dia. A proteção mais simples é guardar três cópias de tudo, em máquinas diferentes. Funciona, e custa: para 1 PB de fotos, você compra 3 PB.

O **erasure coding** dá uma proteção parecida, ou melhor, com cerca de metade do disco. O objeto é dividido em pedaços, alguns extras são calculados, e **qualquer** grupo grande o suficiente de pedaços refaz o original. É assim que serviços de object storage, o HDFS e o Ceph guardam arquivos grandes.

A economia tem um preço, que não aparece ao gravar. Aparece quando um disco morre.

## A Ideia, com um XOR

Você tem dois números, 10 e 6, em dois discos. Em um terceiro, guarde o XOR deles: `10 ^ 6 = 12`.

Se o disco com o 10 morrer: `12 ^ 6 = 10`. Se morrer o do 6: `12 ^ 10 = 6`. Com **1,5 vez** o espaço, você sobrevive à perda de qualquer um dos três. Duas cópias ocupariam 2 vezes para a mesma proteção. Isso é o RAID 5.

Para sobreviver à perda de dois ou mais, o XOR não basta. O código de **Reed-Solomon**, de 1960, faz o mesmo com mais pedaços extras: cada um é uma combinação diferente dos dados. Perder alguns é como ter um sistema de equações em que ainda sobram equações para resolver.

```mermaid
flowchart LR
    O["Objeto"] --> D1["1"] & D2["2"] & D3["3"] & D4["4"]
    D1 & D2 & D3 & D4 --> P1["Paridade 1"] & P2["Paridade 2"]
    D1 -.- A[("Máquina A")]
    D2 -.- B[("Máquina B")]
    D3 -.- C[("Máquina C")]
    D4 -.- E[("Máquina D")]
    P1 -.- F[("Máquina E")]
    P2 -.- G[("Máquina F")]
```

A notação é `RS(k, m)`: k pedaços de dados e m de paridade. Quaisquer k dos k + m bastam.

## Os Números

Escrevi um pequeno em Java, e para cada configuração tentei refazer a partir de **todas** as combinações possíveis de pedaços sobreviventes. A última coluna é a chance de perder o objeto se cada disco tiver 1% de chance de estar morto no mesmo momento:

| Esquema | Espaço | Sobrevive à perda de | Combinações recuperadas | Chance de perda |
|---|---|---|---|---|
| 2 cópias | 2,0x | 1 | | 1 em 10.000 |
| **3 cópias** | **3,0x** | 2 | | 1 em 1 milhão |
| RS(4, 2) | 1,5x | 2 | 15 de 15 | 1 em 51.000 |
| **RS(6, 3)** | **1,5x** | 3 | 84 de 84 | 1 em 830.000 |
| RS(10, 4) | 1,4x | 4 | 1.001 de 1.001 | 1 em 5,4 milhões |

Olhe o RS(4, 2). Ele sobrevive à perda de 2, como as três cópias, e mesmo assim a chance de perda é 20 vezes maior. São 6 discos que podem falhar em vez de 3. "Quantos posso perder" não é a história toda.

Essa conta supõe que os discos falham de forma independente. Na realidade, um rack inteiro fica sem energia, ou um lote de discos da mesma fábrica envelhece junto. Por isso **onde** cada pedaço fica importa tanto quanto o código: 9 pedaços, em 9 máquinas, em pelo menos 3 racks ou zonas diferentes.

## O Preço: Reparar

Uma máquina com um pedaço morre. Para refazê-lo:

| Esquema | Lê da rede | Para refazer |
|---|---|---|
| 3 cópias | 64 MB | 64 MB |
| RS(6, 3) | **64 MB** | 11 MB |
| RS(10, 4) | **64 MB** | 6 MB |

Para refazer um pedaço do RS(10, 4), é preciso ler 10. Para cada byte perdido, 10 atravessam a rede. Quando um disco de 20 TB morre, são 200 TB de leitura espalhados pelo cluster, disputando com os usuários.

E não é só quando um disco morre. Máquinas reiniciam para atualizar o tempo todo. Se alguém pede um objeto com um pedaço ausente no momento, o sistema precisa fazer a conta na hora, para responder: é a **leitura degradada**, mais lenta.

A Microsoft atacou isso no Azure com **códigos de reconstrução local**: além das paridades globais, guarda algumas que cobrem só parte dos pedaços. A falha mais comum, de um só, se resolve lendo um grupo pequeno. Usa um pouco mais de disco, e muito menos rede.

## Quando Não Usar

- **Objetos pequenos.** Dividir 4 KB em 6 pedaços cria 9 operações e 9 registros de metadados para quase nada. Os sistemas juntam muitos objetos pequenos em um bloco grande, e codificam o bloco.
- **Dados que mudam.** Mudar um byte exige recalcular todas as paridades. É para dados escritos uma vez: fotos, vídeos, backups, logs antigos.
- **Dados lidos o tempo todo.** Com três cópias, há três lugares de onde ler. Com pedaços, cada leitura precisa de 6 máquinas, e espera a mais lenta.

Então o comum é combinar: **dados novos em três cópias, e antigos em erasure coding**. O Facebook fez isso com fotos: as das últimas semanas são muito acessadas, e as antigas, quase nunca. O sistema f4 levou as antigas de 3,6 cópias efetivas para 2,8, e depois para 2,1, já contando a proteção contra a perda de um data center inteiro.

A CPU não costuma ser o problema. A minha versão, sem nenhuma otimização, codificou 64 MB em cerca de 100 ms com RS(6, 3). Bibliotecas que usam as instruções vetoriais do processador são dezenas de vezes mais rápidas.

## Não É Backup

Erasure coding e cópias protegem contra **discos** que morrem. Se a aplicação apaga o objeto, ou grava lixo por cima, o lixo é codificado com todo o cuidado, em 9 pedaços. Contra isso existem versões, proteção contra exclusão, e um backup em outro lugar.

E um disco pode devolver dados errados sem dar erro. O código sabe refazer um pedaço que **falta**, mas precisa saber qual é. Por isso cada pedaço tem um checksum, e um processo que lê tudo de tempos em tempos e compara. Veja `merkle-trees`.

## Trade-offs

- **Você provavelmente não vai implementar.** Vai escolher: uma classe de armazenamento na nuvem, uma política no HDFS, um pool no Ceph ou no MinIO. Esta lição é para escolher de olhos abertos.
- **Um k maior economiza disco e piora o reparo.** Ir de RS(6, 3) para RS(10, 4) economiza 7% de espaço, e cada reparo lê os mesmos 64 MB para refazer quase a metade.
- **Exige muitas máquinas.** RS(6, 3) precisa de pelo menos 9, mais uma onde refazer. Com 4 servidores, use cópias.
- **Bancos de dados raramente usam.** Eles mudam dados o tempo todo e precisam de leitura rápida. Ali, a replicação continua sendo a escolha certa.
- **A demora do reparo faz parte da durabilidade.** Quanto mais demora, maior a chance de outra falha nesse meio tempo. Meça quanto o seu cluster leva para recuperar um disco.

## Perguntas de Entrevista

- Como o RS(6, 3) sobrevive a mais perdas que três cópias, usando metade do espaço?
- Por que o RS(4, 2), que também sobrevive a 2 perdas, tem mais chance de perder dados que 3 cópias?
- O que acontece na rede quando um disco de 20 TB morre, com cópias e com erasure coding?
- Quais dados você guardaria em cópias, e quais em erasure coding?
- Por que o erasure coding não substitui o backup?

## Referências

- [Huang et al., "Erasure Coding in Windows Azure Storage" (USENIX ATC 2012)](https://www.usenix.org/conference/atc12/technical-sessions/presentation/huang)
- [Muralidhar et al., "f4: Facebook's Warm BLOB Storage System" (OSDI 2014)](https://www.usenix.org/conference/osdi14/technical-sessions/presentation/muralidhar)
- [Apache Hadoop: HDFS Erasure Coding](https://hadoop.apache.org/docs/stable/hadoop-project-dist/hadoop-hdfs/HDFSErasureCoding.html)
- [Backblaze: Reed-Solomon coding explained, with Java code](https://www.backblaze.com/blog/reed-solomon/)

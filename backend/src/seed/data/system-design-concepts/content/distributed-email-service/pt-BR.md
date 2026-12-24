---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Serviço de E-mail Distribuído"
description: "Buscar em uma caixa de e-mail com um índice só no texto levou 29,6 ms. Incluindo o dono no índice, 0,9 ms. Receber sem perder, listar, buscar, e por que o seu e-mail cai no spam."
difficulty: Intermediate
readingTime: 5
tags:
  - Mensageria
  - Armazenamento de Objetos
  - Escalabilidade
  - Modelagem de Dados
prerequisites:
  - "Message Brokers: Queues vs. Log-Based Streaming"
  - "Object Storage and the Direct-Upload Pattern"
related:
  - {label: "Message Brokers: Queues vs. Log-Based Streaming", slug: message-brokers-queues-vs-logs}
  - {label: "Object Storage and the Direct-Upload Pattern", slug: object-storage-and-direct-upload}
  - {label: "Rate Limiting", slug: rate-limiting}
---

## Visão Geral

Um serviço de e-mail parece uma tabela com mensagens. É quase isso, com um detalhe que muda tudo: **cada consulta é sobre uma pessoa só**. Pôr o dono em primeiro lugar em cada índice deu esta diferença, com 2 milhões de mensagens de 2 mil pessoas:

| Consulta | Sem o dono no índice | Com o dono |
|---|---|---|
| 50 mais recentes da caixa de entrada | 1,6 ms | **0,1 ms** |
| Buscar uma palavra | 29,6 ms | **0,9 ms** |

Na primeira linha, o índice da esquerda tinha só o dono, sem a pasta e a data. Esta lição mostra o caminho de uma mensagem, e a parte que ninguém espera: fazer os outros aceitarem os seus e-mails.

Fiz os testes com o PostgreSQL 18.

## O Caminho de uma Mensagem

```mermaid
flowchart LR
    R["Outro servidor"] -->|"SMTP"| S["Receber"]
    S --> D[("Guardar")]
    D -->|"250 OK"| R
    D --> Q["Fila"]
    Q --> V["Spam e vírus"]
    V --> I["Pasta e busca"]
    I --> A["Avisar o celular"]
```

**Primeiro grave, depois responda `250 OK`.** Com essa resposta, o outro servidor apaga a cópia dele. Se você responder antes e cair, a mensagem se perde para sempre e ninguém fica sabendo.

Se algo está errado do seu lado, responda com um código `4xx`. O outro servidor tenta de novo por dias. O SMTP já nasceu com retentativas.

Spam, vírus e busca vêm depois, por uma fila. O outro servidor não deve esperar por eles. A mesma mensagem pode chegar duas vezes: use o `Message-ID` para reconhecer.

## Guardar

```sql
CREATE INDEX mail_box ON mail (user_id, folder, received_at DESC);

SELECT id, subject FROM mail
WHERE user_id = 7 AND folder = 1
ORDER BY received_at DESC
LIMIT 50;
```

- **Divida por usuário.** Nenhuma consulta cruza duas pessoas, então é a chave perfeita: veja [Sharding](sharding-strategies-rebalancing-and-secondary-indexes).
- **O corpo e os anexos** vão para o armazenamento de objetos. A tabela guarda o assunto, as primeiras linhas e o endereço.
- **Anexos se repetem muito.** O mesmo PDF enviado a 200 colegas pode ser guardado uma vez, pelo hash do conteúdo.

**Contar as não lidas** levou 0,5 ms, e 0,3 ms com um índice só das não lidas. Para caixas comuns, conte na hora. Um contador à parte sai do passo mais cedo ou mais tarde.

## Buscar

Um índice de texto comum acha a palavra nas mensagens de **todo mundo**, e depois descarta as que não são suas. No PostgreSQL, junte os dois:

`CREATE INDEX ON mail USING gin (user_id, tsv)`, com a extensão `btree_gin`.

Em um motor de busca, o equivalente é dividir o índice por usuário. E aqui a ordem é por **data**: a pessoa procura a última fatura, e não a "mais relevante".

## Enviar É Mais Difícil

Escrever para outro servidor é fácil. Ser aceito não é. Três registros no DNS do seu domínio:

| | Diz |
|---|---|
| **SPF** | quais servidores podem enviar por mim |
| **DKIM** | uma assinatura que prova que a mensagem não foi alterada |
| **DMARC** | o que fazer se os dois falharem, e para onde mandar relatórios |

Sem eles, Gmail e Outlook recusam ou mandam para o spam. E há a **reputação**: um endereço novo que manda 100 mil mensagens no primeiro dia parece um robô. Aumente aos poucos, pare de escrever para quem não existe, e ofereça descadastro com um clique.

Separe os domínios: recibos e senhas em um, promoções em outro. Uma campanha ruim não deve parar a recuperação de senha.

Para quase toda empresa a resposta é usar um serviço pronto, como SES, Postmark ou Resend.

## Abrir com Segurança

Um e-mail é HTML escrito por um desconhecido. Tire os scripts, mostre em um `iframe` isolado e carregue as imagens pelo seu próprio servidor, para não contar ao remetente quando e onde a pessoa abriu.

## Trade-offs

- **Dividir por usuário**: simples e cresce bem, e uma caixa gigante fica em uma máquina.
- **Processar depois**: recebe rápido, e a mensagem leva alguns segundos para aparecer.
- **Um serviço de envio pronto**: boa reputação desde o primeiro dia, e mais uma empresa com os seus dados.

## Perguntas de Entrevista

- Por que gravar antes de responder `250 OK`?
- Por que pôr o dono no índice de busca?
- O que diz cada um: SPF, DKIM e DMARC?
- Por que separar as promoções dos e-mails de senha?

## Referências

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 8, "Distributed Email Service"](https://bytebytego.com)
- [IETF — RFC 5321, "Simple Mail Transfer Protocol"](https://datatracker.ietf.org/doc/html/rfc5321)
- [AWS SES Documentation — Warming up dedicated IP addresses](https://docs.aws.amazon.com/ses/latest/dg/dedicated-ip-warming.html)
- [Patrick O'Neil et al., "The Log-Structured Merge-Tree (LSM-Tree)" (Acta Informatica, 1996)](https://www.cs.umb.edu/~poneil/lsmtree.pdf)

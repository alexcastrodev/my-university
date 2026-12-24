---
version: 1.1
updatedAt: 2026-12-24
title: "Armazenamento de Objetos e o Padrão de Upload Direto"
description: "Cinco envios de 200 MB levaram o servidor a 1,2 GB de memória. Passando os dados em pedaços, 121 MB. Enviando direto ao armazenamento, quase nada. O endereço assinado e as conferências que ele exige."
difficulty: Intermediate
readingTime: 5
tags:
  - Armazenamento de Objetos
  - Escalabilidade
  - Design de API
  - Arquitetura Orientada a Eventos
prerequisites:
  - APIs REST
  - Fundamentos de filas de mensagens / brokers
related:
  - The API Gateway
  - Message Brokers: Queues vs. Log-Based Streaming
  - Change Data Capture (CDC)
  - Polyglot Persistence
---

## Visão Geral

Mandei cinco arquivos de 200 MB ao mesmo tempo para um servidor em Node.js 24, de dois jeitos:

| Como o servidor recebe | Pico de memória |
|---|---|
| Junta tudo e depois grava | **1.192 MB** |
| Repassa cada pedaço (*stream*) | 121 MB |

Muitos frameworks fazem o primeiro por padrão. O segundo resolve a memória, mas cada byte ainda passa pelo seu servidor, e ocupa a rede duas vezes: entrando e saindo.

O terceiro jeito é não receber. O celular manda **direto** ao armazenamento, e o seu servidor só dá a permissão.

## O Que É Armazenamento de Objetos

S3, R2, Google Cloud Storage e outros guardam arquivos por um nome. Você grava o objeto inteiro e lê, sem pasta e sem alterar o meio. É barato, mantém cópias em vários lugares e aceita qualquer quantidade.

| Onde | Para quê |
|---|---|
| Armazenamento de objetos | os bytes |
| Banco de dados | de quem é, nome, tamanho, tipo, estado, onde está |

Arquivos dentro do banco deixam backups e cópias lentos. Para coisas pequenas e poucas, como um ícone, não faz mal.

## O Endereço Assinado

```mermaid
sequenceDiagram
    participant C as Celular
    participant S as Servidor
    participant A as Armazenamento
    C->>S: Quero enviar foto.jpg, 3 MB
    S->>S: Confere a permissão e o tamanho
    S->>S: Grava como pending
    S-->>C: Endereço válido por 10 minutos
    C->>A: PUT com os bytes
    C->>S: Terminei
    S->>A: Existe? Qual o tamanho?
    S->>S: Muda para ready
```

```javascript
const s3 = new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' });

const uploadUrl = await getSignedUrl(
  s3,
  new PutObjectCommand({
    Bucket: 'uploads',
    Key: `users/7/${randomUUID()}`,
    ContentLength: size,
  }),
  { expiresIn: 600 },
);
```

O servidor calcula uma assinatura com a chave secreta dele, sem nem falar com o armazenamento. Quem tem o endereço pode fazer **aquela** operação, **naquele** nome, até o prazo.

A opção da primeira linha evita um erro difícil de entender. Por padrão, o SDK atual da AWS põe no endereço a soma de verificação de um corpo **vazio**, e o armazenamento recusa o arquivo real com `BadDigest`. Testei com o SeaweedFS: com a opção, o arquivo do tamanho declarado entrou (`200`), e um maior foi recusado (`403`).

## As Conferências

- **Você escolhe o nome**, e ele é aleatório. Se o nome vem do usuário, um sobrescreve o arquivo do outro.
- **Ponha o tamanho na assinatura** (`ContentLength`). Sem isso, o endereço aceita qualquer tamanho. A alternativa é um `POST` com uma política, que aceita uma faixa.
- **Não acredite no "terminei"** do celular. Pergunte ao armazenamento se o objeto existe e o tamanho dele.
- **O tipo declarado pode mentir.** Olhe os primeiros bytes, e abra imagens e documentos em um processo isolado.
- **O bucket é privado.** Para ler, use outro endereço assinado ou uma CDN.
- **Sirva os arquivos de outro domínio.** Um HTML ou SVG enviado por um usuário, aberto no seu domínio, roda scripts como se fosse você.
- **Permita a origem do seu site** no CORS do bucket, ou o navegador recusa.

## O Que Fica pela Metade

O celular pode pedir um endereço e sumir. Todo dia, apague os registros `pending` com mais de 24 horas, junto com os objetos deles. Para envios em partes, crie uma regra no bucket que remove os incompletos: eles não aparecem na lista, e são cobrados.

Para apagar, primeiro marque no banco e depois apague o objeto. Na ordem contrária, uma falha deixa um registro que aponta para nada.

Arquivos grandes precisam continuar de onde pararam: veja [Envio em Partes](chunked-upload-deduplication-and-delta-sync).

## Trade-offs

- **Direto ao armazenamento**: o seu servidor fica livre, e as conferências vêm depois.
- **Pelo servidor, em pedaços**: você confere enquanto chega, e paga com rede e tempo.
- **Para arquivos pequenos**, como um avatar de 100 KB, passar pelo servidor é mais simples.

## Perguntas de Entrevista

- Por que juntar tudo na memória derruba o servidor?
- Quem pode usar um endereço assinado?
- Por que é o servidor que escolhe o nome do arquivo?
- Como um SVG enviado por um usuário pode atacar o seu site?

## Referências

- [Documentação da AWS S3 — Uploading and copying objects using presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html)
- [Documentação do Google Cloud Storage — Signed URLs](https://cloud.google.com/storage/docs/access-control/signed-urls)
- [Documentação da AWS S3 — Amazon S3 Event Notifications](https://docs.aws.amazon.com/AmazonS3/latest/userguide/EventNotifications.html)
- Martin Kleppmann, *Designing Data-Intensive Applications*, 2ª Edição (O'Reilly) — Capítulo 2, "Data Models and Query Languages" (sobre combinar armazenamento com o formato dos dados)

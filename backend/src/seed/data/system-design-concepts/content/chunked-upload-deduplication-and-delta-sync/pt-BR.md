---
version: 1.1
updatedAt: 2026-12-24
title: "Upload em Chunks, Deduplicação, e Delta Sync"
description: "Um byte no começo de um arquivo de 100 MB obrigou a mandar 100 MB de novo. Cortando pelo conteúdo, 0,9 MB. Como dividir arquivos, continuar um envio parado e não guardar a mesma coisa duas vezes."
difficulty: Advanced
readingTime: 5
tags:
  - Armazenamento de Objetos
  - Escalabilidade
  - Sistemas Distribuídos
  - Performance
prerequisites:
  - Object Storage and the Direct-Upload Pattern
  - Noções básicas de funções de hash
related:
  - Object Storage and the Direct-Upload Pattern
  - Consistent Hashing
  - Distributed ID Generation
---

## Visão Geral

Dividi um arquivo de 100 MB em pedaços, mudei um pouco dele e contei o que precisaria ser enviado de novo:

| Mudança | Pedaços de 1 MB exato | Cortado pelo conteúdo |
|---|---|---|
| 1 byte no começo | **100,0 MB** | 0,9 MB |
| Uma frase no meio | 53,0 MB | **0,3 MB** |

Com pedaços fixos, um byte novo empurra todos os outros, e cada pedaço depois dele fica diferente. Esta lição mostra os dois jeitos de cortar, e quando o simples basta.

Os testes são em Node.js 24.

## Pedaços Fixos: Para Continuar

O motivo mais comum para dividir é outro: a rede cai. Sem pedaços, uma falha em 99% perde tudo.

```mermaid
sequenceDiagram
    participant C as Celular
    participant S as Servidor
    participant A as Armazenamento
    C->>S: Começar, 214 MB
    S-->>C: Envio 9, endereços de 22 partes
    C->>A: Partes, 4 por vez
    Note over C,A: A rede cai na parte 15
    C->>S: O que falta do envio 9?
    S-->>C: 15 a 22
    C->>A: O resto
    C->>S: Terminar
```

No S3 isso se chama *multipart*: partes a partir de 5 MB (a última pode ser menor), até 10 mil. Cada parte tem o seu endereço assinado: veja [Envio Direto](object-storage-and-direct-upload).

Para arquivos que **não mudam**, como fotos e vídeos, pare aqui.

## Cortar pelo Conteúdo

Se o arquivo muda, como um documento ou um disco virtual, deixe o próprio conteúdo dizer onde cortar. A função olha os últimos bytes e corta quando um número calculado a partir deles tem um certo padrão:

```javascript
const MIN = 256 * 1024;
const MAX = 4 * 1024 * 1024;

function split(data) {
  const chunks = [];
  let start = 0;
  let hash = 0;
  for (let i = 0; i < data.length; i++) {
    hash = ((hash << 1) + GEAR[data[i]]) >>> 0;
    const size = i - start + 1;
    if ((size >= MIN && hash >>> 12 === 0) || size >= MAX) {
      chunks.push(data.subarray(start, i + 1));
      start = i + 1;
      hash = 0;
    }
  }
  if (start < data.length) chunks.push(data.subarray(start));
  return chunks;
}
```

`GEAR` é uma tabela com 256 números aleatórios, sempre os mesmos. O padrão de 20 bits zero aparece, em média, a cada 1 MB. O mínimo e o máximo evitam pedaços muito pequenos ou gigantes.

Como o corte depende só dos bytes perto dele, uma mudança atrapalha o seu pedaço, e os cortes seguintes caem nos mesmos lugares de antes.

Custa processamento: cerca de 130 MB por segundo neste código. Versões otimizadas (FastCDC) são muito mais rápidas.

## Não Guardar Duas Vezes

Calcule o SHA-256 de cada pedaço, e use como nome. Pedaços iguais têm nomes iguais:

1. O celular manda a lista de hashes.
2. O servidor responde quais ele não tem.
3. O celular manda só esses.
4. O arquivo vira uma **lista de hashes** na ordem certa.

Uma versão nova do arquivo é uma lista nova, e quase todos os pedaços já estão lá. O histórico de versões fica barato.

Dois cuidados:

- **"Já tenho" é uma informação.** Se a pergunta vale para todos os usuários, alguém descobre se um certo documento existe no seu sistema. E quem só conhece o hash poderia reivindicar o arquivo. Compare **só entre os arquivos do mesmo usuário**.
- **Confira o hash no servidor** ao receber. Senão, alguém grava um conteúdo errado com o nome de outro.

## Apagar

Um pedaço pode pertencer a vários arquivos, então apagar um arquivo não apaga os pedaços. De vez em quando, procure os pedaços que nenhuma lista usa, e apague só os que têm mais de alguns dias. Sem essa espera, você apaga o pedaço de um envio que ainda está terminando.

## Trade-offs

- **Pedaços fixos**: simples e suportados pelo próprio armazenamento, e uma inserção muda tudo depois dela.
- **Pelo conteúdo**: reenvia pouco, e custa processamento e mais código.
- **Pedaços pequenos** economizam mais rede, e criam mais nomes para guardar.

## Perguntas de Entrevista

- Por que um byte no começo muda todos os pedaços fixos?
- Como o celular sabe de onde continuar?
- O que pode vazar quando a comparação é entre todos os usuários?
- Por que não apagar os pedaços junto com o arquivo?

## Referências

- [Rabin, M. O. — "Fingerprinting by Random Polynomials" (Harvard, 1981) — a técnica de rolling hash por trás do content-defined chunking](https://web.archive.org/web/20241221003415/http://www.xmailserver.org/rabin.pdf)
- [AWS S3 Documentation — Uploading and copying objects using multipart upload](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html)
- [Dropbox Tech Blog — "Rewriting the heart of our sync engine"](https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine)
- [rsync — "The rsync algorithm" (Andrew Tridgell, Paul Mackerras)](https://rsync.samba.org/tech_report/)
- [Facebook Engineering — Zstandard: "Smaller and faster data compression with Zstandard"](https://engineering.fb.com/2016/08/31/core-data/smaller-and-faster-data-compression-with-zstandard/)

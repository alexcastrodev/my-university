---
version: 1.0
updatedAt: 2026-12-23
title: "Apagar dados pessoais: do DELETE ao crypto-shredding"
description: "Depois do DELETE e do VACUUM, o e-mail continuava no arquivo da tabela e no log de transações. Onde os dados de uma pessoa realmente estão, como apagar destruindo só a chave, e o backup que trouxe tudo de volta."
difficulty: Advanced
readingTime: 12
tags:
  - Privacidade
  - Segurança
  - Modelagem de Dados
  - Backup
prerequisites: []
related:
  - label: "Event Sourcing and CQRS"
    slug: event-sourcing-and-cqrs
  - label: "Change Data Capture (CDC)"
    slug: change-data-capture
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
---

## Visão Geral

Uma pessoa pede para apagar a conta. A lei (GDPR na Europa, LGPD no Brasil) dá esse direito em muitas situações, e no GDPR a resposta tem prazo: um mês, que pode ser estendido por mais dois em casos complexos.

O `DELETE` é a parte fácil. O mesmo e-mail também está no backup, no log de eventos, no data warehouse, no índice de busca, no log da aplicação e em três fornecedores. Esta lição trata de **achar** essas cópias e de uma técnica para as que não podem ser alteradas: cifrar com uma chave por pessoa, e apagar a chave.

Aqui o assunto é engenharia. O que apagar, o que guardar e por quanto tempo é decisão de quem cuida da parte jurídica.

## Um DELETE Não Apaga

No PostgreSQL 18, uma tabela com 1.000 pessoas, uma delas com o e-mail `segredo777@exemplo.pt`. Depois de cada passo, procurei o texto direto nos arquivos em disco:

| Passo | O `SELECT` encontra | Arquivo da tabela | Log de transações (WAL) |
|---|---|---|---|
| antes | sim | sim | sim |
| `DELETE` | não | **sim** | sim |
| `VACUUM` | não | **sim** | sim |
| `VACUUM FULL` | não | não | **sim** |

O `DELETE` marca a linha como morta. O `VACUUM` libera o espaço para reutilizar, mas não o limpa: os bytes ficam até outra linha ocupar o lugar. E o WAL, se você o arquiva para poder restaurar a qualquer momento, guarda tudo enquanto o arquivo durar.

Para a maioria dos casos isso é aceitável: ninguém lê pela aplicação, e some com o tempo. O que importa é **saber**, e ter um prazo definido para sumir.

## Onde a Pessoa Está

Antes de escrever código, faça o mapa. Para cada tipo de dado: onde está, por quê, e até quando.

| Lugar | Como se apaga |
|---|---|
| Banco principal | `DELETE` ou anonimizar |
| Réplicas | acompanham o principal |
| Cache, índice de busca | apagar pela chave, ou expirar |
| Arquivos (fotos, PDFs) | apagar, **inclusive as versões antigas** do bucket |
| Eventos no Kafka, event store | **não mudam** |
| Backups | **não mudam** |
| Data warehouse, planilhas | um processo próprio, normalmente esquecido |
| Logs da aplicação | retenção curta; melhor não escrever dados pessoais |
| Fornecedores | a API deles, e um comprovante |

Shastri e colegas estudaram o que o GDPR exige de um banco de dados, e deram nome a uma das consequências: *metadata explosion*, a explosão de metadados. Para cada dado, é preciso guardar o dono, a finalidade, o prazo e com quem foi compartilhado. Nos testes deles, adaptar o Redis, o PostgreSQL e um banco comercial resultou em desempenho ruim para esse tipo de consulta. Por isso o mapa precisa nascer com o sistema: depois sai caro.

A regra que mais poupa trabalho é a mais antiga: **o que você não coleta não precisa ser apagado.**

## Apagar ou Anonimizar

Uma fatura precisa ser guardada por anos por obrigação legal, e o próprio artigo 17 abre exceção para esse caso. Então "apagar a pessoa" quase nunca é um `DELETE` em cascata. Costuma ser:

- **apagar** o que não tem mais motivo para existir: preferências, histórico, foto;
- **guardar** o que a lei exige, em separado e com acesso restrito;
- **anonimizar** o que é útil sem a pessoa: "uma venda de 40 euros em março".

Cuidado com a palavra. Trocar o nome por um código, enquanto existe uma tabela que desfaz a troca, é **pseudonimização**, e o considerando 26 diz que isso ainda é dado pessoal. E um "cliente 8841" com código postal, data de nascimento e gênero é fácil de identificar de novo.

## O Que Não Pode Mudar: Apague a Chave

Em um event store, em um tópico do Kafka com retenção longa, ou em um backup, não existe `DELETE`. A saída é escrever o dado **já cifrado**, com uma chave diferente para cada pessoa:

```mermaid
flowchart LR
    K[("Chaves<br/>uma por pessoa")]
    A["Serviço"] -->|"1. pega a chave da 777"| K
    A -->|"2. evento cifrado"| E[("Eventos, nunca mudam")]
    E --> B["Backup"]
    E --> W["Data warehouse"]
```

Para apagar a pessoa, apague **uma linha**: a chave dela. Todas as cópias ficam inúteis ao mesmo tempo, onde quer que estejam. O nome é *crypto-shredding*, e o NIST descreve a mesma ideia para discos, com o nome de *cryptographic erase*.

No teste, a pessoa 777 tinha 5 eventos cifrados:

| | Eventos legíveis da 777 | De outra pessoa |
|---|---|---|
| antes | 5 | 5 |
| depois de apagar a chave | **0** (as 5 linhas continuam lá) | 5 |

```java
byte[] encrypt(SecretKey personKey, byte[] text, String personId) throws GeneralSecurityException {
    byte[] iv = new byte[12];
    random.nextBytes(iv);                                         // SecureRandom, novo a cada vez
    var cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.ENCRYPT_MODE, personKey, new GCMParameterSpec(128, iv));
    cipher.updateAAD(personId.getBytes(UTF_8));                   // prende o texto ao seu dono
    byte[] body = cipher.doFinal(text);
    return ByteBuffer.allocate(12 + body.length).put(iv).put(body).array();
}
```

Custa pouco: 1,1 µs para cifrar e 1,0 µs para decifrar 200 bytes, que viram 228. O `updateAAD` impede que alguém copie o conteúdo de uma pessoa para a linha de outra: ao decifrar com um id diferente, falha com `Tag mismatch`.

## O Backup Que Traz de Volta

O erro mais comum é guardar as chaves no mesmo banco. Fiz dois backups antes de apagar a chave, e restaurei cada um depois:

| Backup | Eventos legíveis da pessoa apagada |
|---|---|
| de tudo | **5** |
| sem a tabela de chaves | **0** |

Com as chaves no backup, restaurar desfaz a exclusão. Portanto:

- **As chaves moram em outro lugar**, com backup próprio e retenção **curta**, 30 dias por exemplo. Passado esse prazo, a exclusão é definitiva.
- **Perder as chaves é perder os dados de todo mundo.** O backup curto existe por isso. Teste a restauração dele.
- **Cifre as chaves** com uma chave mestra, em um KMS. Uma chave do KMS por pessoa sai cara demais.
- **Depois de restaurar qualquer backup, apague de novo** quem pediu desde então. Para isso é preciso uma lista dos ids apagados, guardada fora do backup. É o passo mais fácil de esquecer, e o mais constrangedor: a pessoa que saiu recebe um e-mail de promoção.

## O Que Deixa de Funcionar

- **Buscar.** `WHERE email = ?` não funciona em texto cifrado. Para busca exata, guarde ao lado um HMAC do valor, com uma chave separada. Para "contém", não há solução simples. E o HMAC precisa ser apagado junto: ele ainda identifica a pessoa.
- **Cópias já abertas.** Um índice de busca ou um relatório que guardou o texto legível continua com ele. A chave só protege o que ficou cifrado, então esses lugares precisam do evento de exclusão.
- **Dados de duas pessoas**, como uma mensagem. Com a chave de quem? Decida antes.

Por isso, cifre só os **campos pessoais** do evento. O resto (`pedido 42, 40 euros`) fica legível, e as projeções continuam funcionando depois da exclusão, mostrando "cliente removido".

## Juntando Tudo

1. O pedido cria um registro com data e prazo.
2. O serviço principal apaga ou anonimiza, apaga a chave, e publica `PersonDeleted` na mesma transação (veja `outbox-pattern`).
3. Cada serviço que tem uma cópia escuta, apaga a sua, e **confirma**.
4. Um alerta dispara quando falta uma confirmação depois de alguns dias.
5. O registro fica como prova: o id, a data e quem confirmou. Sem os dados apagados.

E um teste que roda sempre: crie uma pessoa com um nome único, use o sistema, peça a exclusão, e depois **procure esse nome** no banco, no índice, nos arquivos e nos logs. Ele acha a cópia que ninguém colocou no mapa.

## Trade-offs

- **Crypto-shredding é para o que não muda.** Em uma tabela comum, o `DELETE` é mais simples e não custa a busca.
- **Dados pessoais fora do evento** é a alternativa mais simples: o evento leva só o id, e o nome mora em uma tabela normal. Você perde o histórico do dado, e ganha um `DELETE`. Prefira isso ao começar do zero.
- **Texto cifrado sem a chave ainda é dado pessoal?** Autoridades e advogados discutem. Combine com um prazo de validade real para os backups, e não dependa só desse argumento.
- **Criptografia envelhece.** Uma cópia guardada por 30 anos pode vir a ser lida. O prazo de validade também resolve isso.
- **Apagar na hora torna o engano definitivo.** Muitos sistemas desativam a conta, esperam alguns dias, e só então apagam. Avise a pessoa.

## Perguntas de Entrevista

- Depois de um `DELETE` no PostgreSQL, onde o dado ainda pode estar?
- Como você apagaria uma pessoa de um tópico do Kafka com retenção infinita?
- Por que as chaves não devem estar no mesmo backup que os dados?
- Qual é a diferença entre anonimizar e pseudonimizar?
- Como você provaria que uma exclusão chegou a todos os serviços?

## Referências

- [GDPR, Article 17: Right to erasure](https://gdpr-info.eu/art-17-gdpr/)
- [GDPR, Article 12: deadlines for answering the data subject](https://gdpr-info.eu/art-12-gdpr/)
- [Shastri et al., "Understanding and Benchmarking the Impact of GDPR on Database Systems" (PVLDB 2020)](https://www.vldb.org/pvldb/vol13/p1064-shastri.pdf)
- [NIST SP 800-88 Rev. 2: Guidelines for Media Sanitization (cryptographic erase)](https://csrc.nist.gov/pubs/sp/800/88/r2/final)

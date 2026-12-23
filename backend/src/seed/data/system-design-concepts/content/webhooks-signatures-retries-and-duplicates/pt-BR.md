---
version: 1.0
updatedAt: 2026-12-23
title: "Webhooks: assinatura, novas tentativas e duplicatas"
description: "Um webhook é uma requisição HTTP que qualquer um pode falsificar, que chega duas vezes, atrasada e fora de ordem. Como receber em quatro passos, e como enviar sem derrubar o cliente, com os números de cada erro."
difficulty: Intermediate
readingTime: 12
tags:
  - Webhooks
  - Segurança
  - Idempotência
  - Integração
prerequisites: []
related:
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
  - label: "Idempotency in Distributed Systems"
    slug: idempotency
  - label: "Designing a Payment System"
    slug: payment-system-design
---

## Visão Geral

Sua loja precisa saber quando um pagamento foi confirmado. Ela pode perguntar à empresa de pagamentos a cada 10 segundos, ou a empresa pode **avisar**: um `POST` em um endereço seu, quando acontecer. Isso é um webhook.

Parece a integração mais simples que existe, um endpoint que recebe JSON. A dificuldade está no que o HTTP não garante. O endereço é público, então **qualquer um** pode mandar um "pagamento confirmado" falso. A rede falha, então quem envia tenta de novo, e o evento chega **duas vezes**. E dois eventos podem chegar **fora de ordem**.

Esta lição cobre os dois lados: receber e enviar.

## Receber, em Quatro Passos

```mermaid
sequenceDiagram
    participant S as Quem envia
    participant R as Seu endpoint
    participant W as Worker
    S->>R: POST evento, assinatura
    R->>R: 1. confere a assinatura e a hora
    R->>R: 2. guarda, com um id único
    R-->>S: 200
    W->>R: 3. pega da tabela
    W->>W: 4. processa
```

A resposta sai antes do trabalho. Cada passo resolve um problema que medi abaixo.

## Passo 1: São Eles Mesmo?

Os dois lados compartilham uma chave secreta. Quem envia calcula um HMAC do conteúdo com ela, e manda o resultado em um cabeçalho. Você calcula de novo e compara. A especificação Standard Webhooks, que reúne as práticas de várias empresas, define três cabeçalhos:

```text
webhook-id: msg_2KWPBgLlAfxdpx2AI54pPJ85f4W
webhook-timestamp: 1674087231
webhook-signature: v1,K5oZfzN95Z9UVu1EsfQmfVNQhnkZ2pj9o9NDN/H/pI4=
```

O que se assina é `id.timestamp.corpo`, e não só o corpo. No teste:

| O que mudou | Resultado |
|---|---|
| nada | aceito |
| `10.00` virou `99.00` | assinatura errada |
| outro `webhook-id` | assinatura errada |
| a mesma requisição, enviada de novo 10 minutos depois | velha demais |
| a mesma, com o timestamp ajustado | assinatura errada |

Sem o timestamp na assinatura, quem capturasse uma requisição válida poderia repeti-la para sempre.

```java
boolean isAuthentic(byte[] key, String id, long timestamp, byte[] body, String received) throws GeneralSecurityException {
    if (Math.abs(Instant.now().getEpochSecond() - timestamp) > 300) return false;   // 5 minutos
    var mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(key, "HmacSHA256"));
    mac.update((id + "." + timestamp + ".").getBytes(UTF_8));
    String expected = "v1," + Base64.getEncoder().encodeToString(mac.doFinal(body));
    return MessageDigest.isEqual(expected.getBytes(UTF_8), received.getBytes(UTF_8));
}
```

Dois erros fáceis de cometer:

**Conferir o JSON depois de ler.** O framework converte o corpo em um objeto, e você converte de volta para calcular a assinatura. O conteúdo é o mesmo, e os bytes não:

```text
{"id": 7, "amount": 10.00, "note": "caf\u00e9"}   aceito
{"id":7,"amount":10.0,"note":"café"}              assinatura errada
```

Calcule sobre os **bytes crus** recebidos. No Spring, `@RequestBody byte[]`.

**Comparar com `equals`.** Uma comparação comum para no primeiro byte diferente, e o tempo revela quantos estavam certos: 0 ns quando o primeiro estava errado, 9 ns quando só o último estava. O `MessageDigest.isEqual` levou 18 ns nos dois casos. É difícil explorar isso pela internet, mas a solução certa custa uma linha.

## Passos 2 e 3: Responda Primeiro, Trabalhe Depois

Quem envia não espera para sempre. O GitHub dá 10 segundos; a especificação sugere entre 15 e 30. Se você não responder a tempo, para eles **falhou**, mesmo que você tenha feito tudo.

Enviei 200 eventos a um receptor que às vezes é lento, com um remetente que desiste e tenta de novo:

| Receptor | Requisições recebidas | Vezes que o trabalho foi feito |
|---|---|---|
| processa, e depois responde | 249 | **249** |
| coloca em uma fila e responde | 222 | **222** |
| o mesmo, ignorando id repetido | 222 | **200** |

No primeiro caso, 49 clientes teriam recebido o produto duas vezes. A fila torna a repetição menos frequente, mas não a elimina: a resposta pode se perder na volta. O que resolve é o `webhook-id`, que é o mesmo em todas as tentativas:

```sql
INSERT INTO webhook_inbox (webhook_id, body, received_at)
VALUES (?, ?, now())
ON CONFLICT (webhook_id) DO NOTHING;
```

Guarde no banco, e não na memória: se o processo morrer depois de responder 200, quem enviou não vai mandar de novo. E responda 200 também para a duplicata. Um erro a faria voltar.

## Passo 4: A Ordem Não É Garantida

"Assinatura cancelada" pode chegar antes de "assinatura atualizada", porque uma delas falhou e foi enviada de novo. Se você aplicar na ordem em que chegam, a assinatura cancelada volta à vida. Duas saídas:

- **Use o evento só como aviso.** Quando ele chegar, consulte o estado atual na API de quem enviou e guarde. Custa mais uma chamada, e a ordem deixa de importar.
- **Compare a versão ou a data** que vem no evento com a que já está guardada, e descarte a mais antiga.

E mesmo assim **eventos se perdem**: seu servidor ficou fora por mais tempo do que duraram as tentativas. Rode uma conciliação diária que compare os dois lados. Com dinheiro, ela não é opcional.

## Enviar

Quando o webhook é seu, os papéis se invertem. O servidor do cliente é lento, está fora do ar, ou não existe mais.

**Não envie dentro da transação.** Grave o evento na mesma transação que a mudança, e deixe outro processo enviar. É o `outbox-pattern`.

**Tente de novo, cada vez mais espaçado, com acaso.** Um servidor que caiu precisa de tempo. Simulei 10.000 eventos esperando um cliente que caiu, com seis tentativas:

| Intervalo entre tentativas | Pico de requisições por segundo |
|---|---|
| exato (5 s, 15 s, 45 s...) | **10.000** |
| o mesmo, com variação aleatória | 1.321 |

Sem a variação, todas voltam no mesmo instante e derrubam o servidor que tinha acabado de se recuperar. A especificação sugere tentativas ao longo de vários dias.

**Um cliente lento não pode atrasar os outros.** Com uma fila única, um cliente que leva 30 segundos para falhar segura todo mundo. Limite quantos envios simultâneos cada um pode ter.

**Desista, e avise.** Depois de dias falhando, desative o endereço e mande um e-mail. E ofereça uma tela com os últimos envios, a resposta recebida e um botão de "enviar de novo": ela responde a maior parte dos pedidos de suporte.

**Quem escolhe o endereço é o cliente**, e ele pode ser `http://169.254.169.254/`, ou outro da sua rede interna. Quem faz a requisição é o seu servidor. Isso é SSRF: aceite só `https`, confira o IP resolvido, e não siga redirecionamentos.

## Trocar a Chave

Um dia a chave vaza, ou apenas chega a hora de trocar. Se você troca de uma vez, tudo falha até o cliente atualizar. Por isso o cabeçalho de assinatura aceita **mais de uma**, separadas por espaço: por um período, assine com a antiga e com a nova, e quem recebe aceita se qualquer uma for válida.

Use uma chave **por cliente**. Com uma só para todos, qualquer cliente consegue falsificar eventos para os outros.

## O Que Vai no Corpo

| | Tudo sobre o evento | Só o tipo e o id |
|---|---|---|
| Chamada a mais na API | não | sim |
| Fora de ordem | precisa ser tratado | não importa |
| Dados pessoais no log dos outros | sim | não |
| Mudar o formato | difícil: é um contrato | fácil |

Não há resposta única. Para dados sensíveis, mande só o id. Nos dois casos, campos novos podem aparecer: quem recebe deve ignorar o que não conhece.

## Trade-offs

- **Webhook ou perguntar de tempos em tempos?** Perguntar a cada minuto é mais simples, não exige endereço público, e não perde eventos. Se um atraso de um minuto é aceitável e o volume é baixo, pode ser a melhor escolha.
- **Webhook ou fila?** Entre os seus próprios serviços, use uma fila ou o Kafka. Webhook é para cruzar a fronteira entre empresas, onde a única coisa em comum é o HTTP.
- **HMAC ou assinatura assimétrica?** Com HMAC, quem verifica também consegue falsificar. Com chave pública isso não acontece, e a chave não precisa ser secreta do lado de quem recebe. HMAC é mais simples e basta para a maioria.
- **Uma lista de IPs permitidos** ajuda, e não substitui a assinatura. IPs mudam, e no dia em que mudarem você para de receber.
- **Testar localmente é chato.** Grave requisições reais, com corpo e cabeçalhos, e use nos testes, com um relógio que você controla.

## Perguntas de Entrevista

- Por que a assinatura é calculada sobre os bytes crus, e por que inclui o timestamp?
- O receptor processou o evento, mas a resposta se perdeu. O que acontece?
- Como você trata "cancelada" chegando antes de "atualizada"?
- Por que as novas tentativas devem ter uma variação aleatória?
- Qual é o risco de fazer uma requisição para um endereço cadastrado pelo cliente?

## Referências

- [Standard Webhooks specification](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md)
- [GitHub: Best practices for using webhooks](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks)
- [RFC 2104: HMAC, Keyed-Hashing for Message Authentication](https://www.rfc-editor.org/rfc/rfc2104)

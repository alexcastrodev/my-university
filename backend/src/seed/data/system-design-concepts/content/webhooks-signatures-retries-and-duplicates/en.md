---
version: 1.0
updatedAt: 2026-12-23
title: "Webhooks: Signatures, Retries and Duplicates"
description: "A webhook is an HTTP request that anyone can forge, that arrives twice, late and out of order. How to receive it in four steps, how to send it without knocking over the customer, with the numbers of each mistake."
difficulty: Intermediate
readingTime: 12
tags:
  - Webhooks
  - Security
  - Idempotency
  - Integration
prerequisites: []
related:
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
  - label: "Idempotency in Distributed Systems"
    slug: idempotency
  - label: "Designing a Payment System"
    slug: payment-system-design
---

## Overview

Your shop needs to know when a payment was confirmed. It can ask the payment company every 10 seconds, or the company can **notify you**: a `POST` to an address of yours, when it happens. This is a webhook.

It looks like the simplest integration there is, an endpoint that receives JSON. The difficulty is in what HTTP does not guarantee. The address is public, so **anyone** can send a false "payment confirmed". The network fails, so the sender tries again, and the event arrives **twice**. And two events can arrive **out of order**.

This lesson covers the two sides: receiving and sending.

## Receiving, in Four Steps

```mermaid
sequenceDiagram
    participant S as Sender
    participant R as Your endpoint
    participant W as Worker
    S->>R: POST event, signature
    R->>R: 1. check the signature and time
    R->>R: 2. store it, with a unique id
    R-->>S: 200
    W->>R: 3. take from the table
    W->>W: 4. process
```

The answer goes out before the work. Each step solves a problem that I measured below.

## Step 1: Is It Really Them?

The two sides share a secret key. The sender calculates an HMAC of the content with it, and sends the result in a header. You calculate it again and compare. The Standard Webhooks specification, which gathers the practices of several companies, defines three headers:

```text
webhook-id: msg_2KWPBgLlAfxdpx2AI54pPJ85f4W
webhook-timestamp: 1674087231
webhook-signature: v1,K5oZfzN95Z9UVu1EsfQmfVNQhnkZ2pj9o9NDN/H/pI4=
```

What is signed is `id.timestamp.body`, and not only the body. In the test:

| What changed | Result |
|---|---|
| nothing | accepted |
| `10.00` became `99.00` | wrong signature |
| another `webhook-id` | wrong signature |
| the same request, sent again 10 minutes later | too old |
| the same, with the timestamp adjusted | wrong signature |

Without the timestamp in the signature, whoever captured one valid request could repeat it forever.

```java
boolean isAuthentic(byte[] key, String id, long timestamp, byte[] body, String received) throws GeneralSecurityException {
    if (Math.abs(Instant.now().getEpochSecond() - timestamp) > 300) return false;   // 5 minutes
    var mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(key, "HmacSHA256"));
    mac.update((id + "." + timestamp + ".").getBytes(UTF_8));
    String expected = "v1," + Base64.getEncoder().encodeToString(mac.doFinal(body));
    return MessageDigest.isEqual(expected.getBytes(UTF_8), received.getBytes(UTF_8));
}
```

Two mistakes that are easy to make:

**Checking the JSON after reading it.** The framework converts the body into an object, and you convert it back to calculate the signature. The content is the same, and the bytes are not:

```text
{"id": 7, "amount": 10.00, "note": "caf\u00e9"}   accepted
{"id":7,"amount":10.0,"note":"café"}              wrong signature
```

Calculate it over the **raw bytes** received. In Spring, `@RequestBody byte[]`.

**Comparing with `equals`.** A common comparison stops at the first different byte, and the time reveals how many were right: 0 ns when the first was wrong, 9 ns when only the last was. `MessageDigest.isEqual` took 18 ns in both cases. It is difficult to exploit this over the internet, but the correct solution costs one line.

## Steps 2 and 3: Answer First, Work Later

The sender does not wait forever. GitHub gives 10 seconds; the specification suggests between 15 and 30. If you do not answer in time, for them **it failed**, even if you did everything.

I sent 200 events to a receiver that is sometimes slow, with a sender that gives up and tries again:

| Receiver | Requests received | Times the work was done |
|---|---|---|
| processes, and then answers | 249 | **249** |
| puts it in a queue and answers | 222 | **222** |
| the same, ignoring a repeated id | 222 | **200** |

49 customers would have received the product twice in the first case. The queue makes repetition less frequent, but does not eliminate it: the answer can be lost on the way back. What solves it is the `webhook-id`, which is the same in all the attempts:

```sql
INSERT INTO webhook_inbox (webhook_id, body, received_at)
VALUES (?, ?, now())
ON CONFLICT (webhook_id) DO NOTHING;
```

Store it in the database, and not in memory: if the process dies after answering 200, the sender will not send it again. And answer 200 to the duplicate too. An error would make it come back.

## Step 4: The Order Is Not Guaranteed

"Subscription cancelled" can arrive before "subscription updated", because one of them failed and was sent again. If you apply them in the order in which they arrive, the cancelled subscription comes back to life. Two ways out:

- **Use the event only as a warning.** When it arrives, query the current state in the sender's API and store it. It costs one more call, and the order no longer matters.
- **Compare the version or the date** that comes in the event with the one already stored, and discard the older one.

And even then **events get lost**: your server was down for longer than the retries lasted. Run a daily reconciliation that compares the two sides. With money, it is not optional.

## Sending

When the webhook is yours, the roles are reversed. The customer's server is slow, is down, or no longer exists.

**Do not send inside the transaction.** Record the event in the same transaction as the change, and let another process send it. It is the `outbox-pattern`.

**Try again, further and further apart, with randomness.** A server that fell needs time. I simulated 10,000 events waiting for a customer who went down, with six attempts:

| Interval between attempts | Peak of requests per second |
|---|---|
| exact (5 s, 15 s, 45 s...) | **10,000** |
| the same, with random variation | 1,321 |

Without the variation, all of them come back at the same instant and knock over the server that had just recovered. The specification suggests attempts over several days.

**One slow customer must not delay the others.** With a single queue, a customer that takes 30 seconds to fail holds everybody. Limit how many simultaneous sends each one can have.

**Give up, and warn.** After days failing, disable the address and send an email. And offer a screen with the latest sends, the answer received and a "send again" button: it answers most of the support requests.

**The address is chosen by the customer**, and it can be `http://169.254.169.254/`, or another one of your internal network. Your server makes the request. This is SSRF: allow only `https`, check the resolved IP, and do not follow redirects.

## Changing the Key

One day the key leaks, or it is just time to change it. If you switch at once, everything fails until the customer updates. That is why the signature header accepts **more than one**, separated by a space: for a period, sign with the old and with the new, and the receiver accepts if any is valid.

Use one key **per customer**. With a single one for all of them, any customer can forge events for the others.

## What Goes in the Body

| | Everything about the event | Only the type and the id |
|---|---|---|
| Extra call to the API | no | yes |
| Out of order | has to be handled | does not matter |
| Personal data in the logs of others | yes | no |
| Changing the format | difficult: it is a contract | easy |

There is no single answer. For sensitive data, send only the id. In both cases, new fields may appear: the receiver should ignore what it does not know.

## Trade-offs

- **Webhook or polling?** Asking every minute is simpler, does not require a public address, and does not lose events. If a delay of one minute is acceptable and the volume is low, it may be the best choice.
- **Webhook or queue?** Between your own services, use a queue or Kafka. Webhook is for crossing the border between companies, where the only thing in common is HTTP.
- **HMAC or asymmetric signature?** With HMAC, whoever verifies can also forge. With a public key this does not happen, and the key does not have to be secret on the receiver's side. HMAC is simpler and enough for most.
- **A list of allowed IPs** helps, and does not replace the signature. IPs change, and the day they change, you stop receiving.
- **Testing locally is annoying.** Record real requests, with body and headers, and use them in the tests, with a clock that you control.

## Interview Questions

- Why is the signature calculated over the raw bytes, and why does it include the timestamp?
- The receiver processed the event, but the answer was lost. What happens?
- How do you handle "cancelled" arriving before "updated"?
- Why should retries have a random variation?
- What is the risk of making a request to an address registered by the customer?

## References

- [Standard Webhooks specification](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md)
- [GitHub: Best practices for using webhooks](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks)
- [RFC 2104: HMAC, Keyed-Hashing for Message Authentication](https://www.rfc-editor.org/rfc/rfc2104)

---
version: 1.1
updatedAt: 2026-12-24
title: "Service Mesh e o Padrão Sidecar"
description: "Dois proxies com criptografia somaram 0,17 ms por chamada e, com novas tentativas, transformaram 100 erros em 400 em zero, sem mudar o código. O que um service mesh faz, quanto custa, e quando é demais."
difficulty: Advanced
readingTime: 4
tags:
  - Microsserviços
  - Redes
  - Sistemas Distribuídos
  - Observabilidade
  - Segurança
prerequisites:
  - label: "The API Gateway"
    slug: api-gateway
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
related:
  - label: "The API Gateway"
    slug: api-gateway
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Distributed Tracing and Observability"
    slug: distributed-tracing-and-observability
  - label: "Authentication and Authorization at Scale"
    slug: authentication-and-authorization-at-scale
---

## Visão Geral

Pus um proxy Envoy ao lado de cada um de dois serviços, e comparei:

| | Mediana | Os 1% mais lentos |
|---|---|---|
| Chamada direta | 0,075 ms | 0,18 ms |
| Por dois proxies | 0,283 ms | 0,47 ms |
| Dois proxies, com criptografia | **0,244 ms** | **0,44 ms** |

A criptografia não pesou: a diferença entre as duas últimas está dentro da variação do teste. O que custa é passar pelos proxies, cerca de 0,17 ms por chamada.

Depois fiz o serviço falhar em 1 de cada 4 pedidos, e liguei duas novas tentativas no proxy:

| | Erros em 400 pedidos |
|---|---|
| Sem novas tentativas | 100 |
| Com | **0** |

O código dos dois serviços não mudou. Essa é a promessa de um **service mesh**: segurança, novas tentativas e métricas entre serviços, fora do código.

## Como Funciona

```mermaid
flowchart LR
    subgraph P1["Pedidos"]
      A["Aplicação"] --> E1["Proxy"]
    end
    subgraph P2["Pagamentos"]
      E2["Proxy"] --> B["Aplicação"]
    end
    E1 -->|"cifrado, os dois identificados"| E2
    C["Controle"] -.->|"regras e certificados"| E1
    C -.-> E2
```

- **Os proxies** (*sidecars*) ficam ao lado de cada cópia da aplicação, e todo o tráfego passa por eles.
- **O controle** distribui regras e certificados.

A aplicação chama `http://payments` como sempre, e não sabe que há um proxy.

## O Maior Ganho: Identidade

Cada serviço tem um certificado, e os dois lados conferem. Tentei chamar pagamentos sem um, e a conexão foi fechada. Aí uma regra como "só `orders` chama `payments`" não depende mais do endereço IP.

Trocar centenas de certificados todo dia à mão não dá. O mesh faz sozinho, e esse costuma ser o motivo para adotar.

## O Perigo das Novas Tentativas

No teste, elas foram perfeitas. Com um serviço **sobrecarregado**, são gasolina: mais pedidos para quem já não dá conta. E elas se multiplicam. Três serviços em cadeia, cada um fazendo até 3 tentativas, podem transformar 1 pedido em **27**.

- Tente de novo em **uma** camada só: no código ou no mesh.
- Só o que pode ser repetido. Um pagamento precisa de uma [chave de idempotência](idempotency).
- Limite: no máximo 10% a 20% de pedidos a mais.

## Quanto Custa

- **Memória**: 28 MB por proxy no meu teste, com uma configuração mínima. Com 300 cópias, são mais de 8 GB, e em um mesh grande cada um usa mais.
- **Mais um suspeito** em todo incidente: foi a aplicação, ou o proxy?
- **Atualizações** de uma peça central, por onde tudo passa.

Para reduzir isso, o Istio tem o modo *ambient*: um proxy por máquina cuida da criptografia, e outro, opcional, das regras de HTTP. O Cilium faz parte do trabalho no kernel.

## Você Precisa?

| Situação | Sugestão |
|---|---|
| Até uns 10 serviços | uma biblioteca com timeout e novas tentativas |
| Uma linguagem só | uma biblioteca compartilhada |
| Só criptografia entre máquinas | Cilium ou WireGuard |
| Muitas equipes e linguagens, com regra de identidade mútua | service mesh |
| Sem Kubernetes e sem equipe de plataforma | agora não |

E um mesh não conserta o desenho. Se um pedido passa por 12 serviços, ele só mostra isso com mais clareza.

## O Sidecar sem o Mesh

O padrão é útil sozinho: um contêiner ao lado da aplicação para coletar logs, renovar um segredo ou conectar ao banco. O Kubernetes tem suporte próprio: eles iniciam antes da aplicação e terminam depois.

## Trade-offs

- **Mesh**: as mesmas regras para todas as linguagens, e mais um sistema complexo.
- **Biblioteca**: simples e rápida, e cada linguagem precisa da sua, atualizada em cada serviço.
- **Nada**: certo para poucos serviços. A maioria das empresas está aqui.

## Perguntas de Entrevista

- O que o proxy fez sem o código mudar?
- Como novas tentativas podem piorar um incidente?
- Por que uma identidade por certificado é melhor que por IP?
- Com 6 serviços em uma linguagem, o que você usaria?

## Referências

- [Istio — Architecture (Data Plane and Control Plane)](https://istio.io/latest/docs/ops/deployment/architecture/)
- [Envoy Proxy — What is Envoy?](https://www.envoyproxy.io/docs/envoy/latest/intro/what_is_envoy)
- [Kubernetes Documentation — Sidecar Containers](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/)
- William Morgan, "Service Mesh: A Critical Component of the Cloud Native Stack" (originalmente publicado no blog da Buoyant, republicado pela CNCF, 2017)

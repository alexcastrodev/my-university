---
version: 1.0
updatedAt: 2026-12-23
title: "Teste de carga e o erro que esconde a lentidão (coordinated omission)"
summary: "Um servidor parou por 2 segundos em um teste de 10, e o relatório disse que 99% das respostas levaram até 31 ms. O modelo aberto e o fechado, um teste em k6, e como achar o limite."
---
## Objective

Um teste de carga responde uma pergunta: com tanta gente assim, o sistema ainda responde bem? É fácil rodar um e receber uma resposta bonita e errada.

O erro mais comum tem nome, dado por Gil Tene: **coordinated omission** (omissão coordenada). O teste espera a resposta antes de fazer a próxima requisição. Quando o servidor congela, o teste congela junto, para de pedir, e não registra a espera de todo mundo que teria chegado nesse meio tempo.

Este conceito mostra o erro com números, como escrever o teste do jeito certo com o k6, e como achar o limite do sistema.

## Use Cases

- **Antes de um dia grande**: promoção, matrícula, lançamento de campanha.
- **Escolher o tamanho** da máquina, do pool de conexões e o número de instâncias.
- **Comparar duas versões** antes de um deploy.
- **Descobrir o que quebra primeiro**, e ver se o sistema se recupera depois.

## Deep Dive

### A mesma pausa, duas respostas

Fiz um servidor que responde em 20 ms, e o congelei por 2 segundos no meio de um teste de 10. Medi a mesma pausa de duas formas:

| | Metade em até | 99% em até | A mais lenta |
|---|---|---|---|
| **fechado**: 2 usuários, cada um espera a resposta | 21 ms | **31 ms** | 2.024 ms |
| **aberto**: 100 por segundo, sem esperar | 21 ms | **1.937 ms** | 2.026 ms |

O servidor ficou parado 20% do tempo, e o primeiro relatório diz que 99% das requisições foram rápidas. Durante a pausa, cada um dos dois usuários fez **uma** requisição. As pessoas reais, que não se conhecem, teriam continuado a chegar: cerca de 200.

A regra: meça a partir do momento em que a requisição **deveria ter saído**, e não de quando ela conseguiu sair.

### Fechado ou aberto?

- **Fechado**: um número fixo de usuários, e cada um só faz uma nova requisição depois da resposta anterior. Representa um sistema com poucos usuários conhecidos: uma tela interna, um grupo de workers que lê de uma fila.
- **Aberto**: as requisições chegam em um ritmo, não importa como está o servidor. Representa um site público.

Schroeder, Wierman e Harchol-Balter mostraram em 2006 que a escolha muda muito os resultados, e que a maioria dos geradores que eles levantaram assumia o modelo fechado, um ponto a que se dá pouca atenção. Em muitas ferramentas ele ainda é o padrão: "100 usuários virtuais" é fechado.

### Com o k6

```javascript
import http from 'k6/http';

export const options = {
  scenarios: {
    orders: {
      executor: 'constant-arrival-rate',
      rate: 100, timeUnit: '1s', duration: '10s',
      preAllocatedVUs: 50, maxVUs: 500,
    },
  },
  thresholds: {
    http_req_duration: ['p(99)<500'],
    http_req_failed: ['rate<0.01'],
    dropped_iterations: ['count==0'],
  },
};

export default function () {
  http.get(`${__ENV.URL}/orders`);
}
```

```bash
k6 run -e URL=http://ambiente-de-teste orders.js
```

`constant-arrival-rate` é o modelo aberto. O número de usuários virtuais é só o recurso para manter o ritmo. No teste com a pausa:

| | 99% em até | Requisições |
|---|---|---|
| `vus: 2` | 31 ms | 690 |
| `constant-arrival-rate` | **1,96 s** | 923 |

Houve também 77 `dropped_iterations`: requisições que o k6 deveria ter feito e não conseguiu, por falta de usuários virtuais prontos. Sem o limite sobre esse número, o teste mandaria menos carga do que você pediu, em silêncio.

Com um `threshold` estourado, o k6 sai com código 99, e o build falha. No Gatling, o modelo aberto é `constantUsersPerSec`, e o fechado é `constantConcurrentUsers`.

### Achar o limite

O servidor do teste atende 20 requisições por vez, 20 ms cada: em teoria, 1.000 por segundo. Subindo o ritmo:

| Ritmo | Metade em até | 99% em até |
|---|---|---|
| 500/s | 21 ms | 21 ms |
| 900/s | 21 ms | 22 ms |
| 1.000/s | 97 ms | 249 ms |
| 1.200/s | 578 ms | 1.165 ms |

Quase não há aviso: com 90% está tudo bem, e com 100% a fila só cresce. Em 1.200/s, os tempos dependem de quanto o teste durou: com mais 4 segundos, seriam piores.

O modelo fechado não mostra essa parede. Com 20, 40 e 160 usuários, o servidor entregou cerca de 900 por segundo em todos, e o tempo foi de 22 para 44 e para 178 ms. Parece um sistema que piora suavemente, porque os usuários esperam em vez de se acumular.

Um sistema real é menos regular que este, então o tempo começa a subir antes. Planeje trabalhar bem abaixo do limite.

### O que olhar no resultado

- **Percentis, nunca só a média.** Na pausa, a média foi 246 ms: ela não descreve ninguém. Metade esperou 21 ms, e alguns, 2 segundos.
- **As mais lentas importam mais do que parece.** Se uma página faz 20 chamadas, e cada uma é lenta 1% das vezes, 18% das páginas são lentas.
- **Não tire média de percentis.** O p99 de três máquinas não é a média dos três p99. Junte os dados, ou os histogramas, e calcule de novo.
- **Olhe o servidor ao mesmo tempo**: CPU, pool de conexões, coleta de lixo. Sem isso, você sabe que ficou lento, e não por quê.

### Antes de confiar no número

- **A máquina que gera a carga é o limite?** Se a CPU dela está em 100%, você mediu a máquina errada.
- **Dados suficientes.** Uma consulta em uma tabela de 1.000 linhas é rápida sem índice.
- **Requisições variadas.** Pedir sempre o mesmo produto testa o cache.
- **Aqueça.** A JVM é lenta nos primeiros segundos. Descarte-os.
- **Tempo suficiente.** Vazamento de memória e disco cheio não aparecem em 5 minutos. Rode um teste de horas antes de uma data importante.

## Trade-offs

- **Nunca rode contra um sistema que não é seu**, e avise antes de rodar no seu. Para quem recebe, um teste de carga é idêntico a um ataque.
- **Produção é o único lugar igual a produção.** Em um ambiente menor, use para **comparar** versões, e não prometa o número absoluto.
- **Em cada build, só um teste curto.** Um minuto com um limite folgado pega uma regressão séria. Máquinas de build compartilhadas variam demais para um limite apertado.
- **Serviços externos entram na conta.** Simule o pagamento e o e-mail, com o atraso real, e não com uma resposta imediata.
- **Medir um método é outra coisa.** Para isso, use o JMH: veja `microbenchmarking-and-jmh`.

## Documentation Links

- [Schroeder, Wierman and Harchol-Balter: Open Versus Closed, A Cautionary Tale (NSDI 2006)](https://www.usenix.org/conference/nsdi-06/open-versus-closed-cautionary-tale) - doc
- [Dean and Barroso: The Tail at Scale](https://research.google/pubs/the-tail-at-scale/) - doc
- [k6: Open and closed models](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/) - doc
- [Gatling: Injection](https://docs.gatling.io/concepts/injection/) - doc
- [wrk2, by Gil Tene: Coordinated Omission explained](https://github.com/giltene/wrk2) - doc

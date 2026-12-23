---
version: 1.0
updatedAt: 2026-12-23
title: "Registros de decisão de arquitetura e a Lei de Conway"
summary: "O código mostra o que foi feito, e nunca por quê. Como registrar uma decisão em uma página, e como descobrir no histórico do git a arquitetura que existe de verdade: no Kafka, 73% dos commits de um módulo também mexem em outro."
---
## Objective

Duas coisas que o código não conta: **por que** ele é assim, e **quem** o fez. A primeira se resolve com um texto de uma página. A segunda explica por que algumas arquiteturas nunca ficam como foram desenhadas.

## Use Cases

- "Por que não usamos Kafka aqui?", pela terceira vez no ano.
- Alguém quer remover uma coisa estranha, e ninguém sabe se pode.
- Dividir um sistema entre times, ou entender por que a divisão não funcionou.

## Deep Dive

### O registro de decisão

Michael Nygard propôs o formato em 2011, a partir de um problema que todo mundo conhece. Alguém encontra uma decisão estranha e tem duas opções: aceitar sem entender, ou mudar sem entender. Ele sugeriu guardar, no repositório, um arquivo curto para cada decisão importante: um *Architecture Decision Record*.

```markdown
# 12. Usar uma tabela como fila de tarefas, e não um broker

Data: 2026-12-10
Status: aceita

## Contexto
Enviamos cerca de 3 e-mails por segundo. O time tem quatro pessoas, e ninguém
operou um broker. Já temos PostgreSQL, com backup e monitoramento.

## Decisão
Vamos guardar as tarefas em uma tabela e pegá-las com FOR UPDATE SKIP LOCKED.

## Consequências
+ Criar o pedido e a tarefa acontece na mesma transação.
+ Nada novo para operar.
- O banco recebe também essa carga.
- Se passarmos de 500 tarefas por segundo, ou precisarmos de vários consumidores
  do mesmo evento, esta decisão deve ser revista.
```

- **Contexto:** os fatos que existiam naquele dia, sem defender nada. É a parte mais valiosa, porque é a que se esquece primeiro.
- **Decisão:** uma frase, na voz ativa. "Vamos...".
- **Consequências:** todas, inclusive as ruins. Um ADR só com vantagens é propaganda.

A última linha do exemplo vale muito: ela diz **quando mudar de ideia**. Quem chegar daqui a dois anos sabe se o motivo ainda existe.

### As regras que fazem funcionar

- **No repositório**, em `docs/adr/0012-fila-em-uma-tabela.md`, e no mesmo PR do código. Na wiki ninguém acha.
- **Uma página ou duas.** Se leva um dia inteiro, ninguém escreve o próximo.
- **Não edite depois.** A decisão mudou? Escreva outro, e marque o antigo: `Status: substituída pela 0031`. O histórico é justamente o que você quer guardar.
- **Registre as alternativas que perderam**, com uma frase do motivo. É isso que evita a terceira discussão.

### O que merece um

Nygard fala do que afeta a estrutura, as características não funcionais, as dependências, as interfaces ou as técnicas de construção. Na prática, pergunte: **é caro de desfazer?** ou **alguém vai perguntar por quê?**

| Sim | Não |
|---|---|
| O banco, o broker, o formato de um evento | O nome de uma classe |
| "Não usamos ORM neste módulo" | Uma biblioteca usada em um só lugar |
| Como dividimos o sistema | O que o linter já garante |

Se a decisão pode ser verificada, escreva também o teste. "O domínio não depende do Spring" é uma linha em um ADR e uma regra no ArchUnit. O texto explica, e o teste não deixa ninguém esquecer.

### A Lei de Conway

Em 1968, Melvin Conway escreveu que organizações que projetam sistemas estão limitadas a produzir projetos que são **cópias das estruturas de comunicação** dessas organizações.

O motivo é simples. Para duas partes conversarem, duas pessoas precisam combinar como. Onde conversar é fácil, a interface fica frouxa e as partes se misturam. Onde é difícil, aparece uma fronteira rígida, mesmo que não faça sentido para o produto.

Por isso, um diagrama com cinco serviços e um time só tende a virar um sistema com cinco deploys e um bloco único. E dois times no mesmo módulo tendem a criar duas metades que se evitam.

A consequência prática é decidir os dois juntos. Se você quer dois serviços independentes, entregue-os a dois times que consigam publicar sem pedir licença ao outro. O livro *Team Topologies* chama isso de manobra inversa de Conway.

### A arquitetura que existe, no log do git

O diagrama mostra a intenção. O histórico mostra o que acontece: arquivos que **sempre mudam juntos** são uma coisa só, não importa o que dizem as pastas. Conte, para cada par de módulos, quantos commits mexeram nos dois.

No repositório do Apache Kafka, de janeiro de 2025 a novembro de 2026 (4.217 commits, dos quais deixei de fora os 56 que mexeram em mais de 50 arquivos):

| Par | Commits nos dois | Do módulo com menos commits |
|---|---|---|
| `core` e `server` | 235 | **73%** |
| `core` e `server-common` | 104 | 54% |
| `core` e `storage` | 102 | 42% |
| `clients` e `core` | 279 | 28% |
| `clients` e `streams` | 70 | **10%** |

Quase três quartos das mudanças em `server` precisaram também do `core`: por enquanto, são um módulo em duas pastas. Já o `streams` muda praticamente sozinho. Se você tivesse que dividir esse projeto entre dois times, esta tabela diz onde cortar, e onde não.

Para fazer no seu, os dados brutos vêm de um comando:

```bash
git log --no-merges --since=2025-01-01 --name-only --format=format:@@
```

Cada bloco depois de `@@` é um commit. Pegue a primeira pasta de cada arquivo e conte os pares. Deixe de fora os commits gigantes: reformatar tudo liga tudo.

Mudar junto nem sempre é errado. Teste e código devem. Dois **serviços** com deploys separados, não.

### Usando os dois

Ao dividir algo, escreva no ADR **quem vai cuidar de cada parte**. Se a resposta for "as mesmas pessoas", pergunte o que a separação traz. E quando o histórico mostrar dois módulos grudados, há duas saídas honestas: juntá-los, ou descobrir qual conceito está faltando entre os dois.

## Trade-offs

- **ADRs envelhecem.** É de propósito: são um diário, não a documentação do estado atual. Para isso, mantenha um diagrama atualizado e o índice com o status de cada um.
- **Não escreva 40 em retrospecto.** Comece pela próxima decisão, mais as duas ou três sobre as quais todo mundo pergunta.
- **Não substitui a conversa.** Um ADR aberto como PR é um bom lugar para discutir. Escrito depois, por uma pessoa só, ele apenas comunica.
- **A Lei de Conway é uma observação, não uma sentença.** Times pequenos com boas fronteiras dentro do código vivem bem com um monólito modular.
- **Mudanças em comum dizem onde olhar, não o que fazer.** Um par pode estar alto por causa de um único projeto do ano passado. Olhe os commits antes de propor uma reorganização.

## Documentation Links

- [Michael Nygard: Documenting Architecture Decisions (2011)](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions) - doc
- [Melvin Conway: How Do Committees Invent? (1968)](https://www.melconway.com/Home/Committees_Paper.html) - doc
- [Architectural Decision Records (templates and tools)](https://adr.github.io/) - doc

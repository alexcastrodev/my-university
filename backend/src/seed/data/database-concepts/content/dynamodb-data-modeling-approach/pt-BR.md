---
version: 1.1
updatedAt: 2026-12-24
title: "Modelagem de Dados no DynamoDB: Uma Abordagem Orientada a Padrões de Acesso Primeiro"
summary: Como desenhar uma tabela do DynamoDB em cinco passos, começando pelas buscas e não pelas tabelas.
---
## Objective

Em SQL, você desenha as tabelas primeiro, e as buscas vêm depois. No DynamoDB é o contrário: você lista as buscas, e desenha a chave para elas. Se trocar a ordem, você paga em cada busca. Esta lição faz o processo inteiro com uma loja pequena.

## Use Cases

- Desenhar a primeira tabela de um projeto.
- Revisar um desenho antes de criar a tabela.
- Explicar a um time que vem do SQL por que a ordem muda.

## Deep Dive

### Passo 1: escreva as buscas

Antes de qualquer tabela, uma linha por busca, com o que você tem em mãos:

| # | Busca | Eu tenho |
|---|---|---|
| 1 | O perfil de um usuário | usuário |
| 2 | Os 10 últimos pedidos de um usuário | usuário |
| 3 | Um pedido com os itens dele | pedido |
| 4 | Os pedidos abertos, de todos | nada |

Passe por cada tela e cada endereço da API. Acrescente quantas vezes por segundo, e quantos itens voltam. Se você não consegue preencher esta tabela, **ainda não é hora de DynamoDB**.

### Passo 2: junte o que é lido junto

Itens com a mesma `PK` são lidos em uma busca só. Comece pelas buscas que trazem várias coisas:

| Item | PK | SK |
|---|---|---|
| Usuário | `USER#1` | `PROFILE` |
| Pedido | `USER#1` | `ORDER#2026-12-24#77` |
| Item do pedido | `ORDER#77` | `ITEM#1` |

As buscas 1 e 2 estão resolvidas. Para a terceira, os itens do pedido ficam na própria partição.

### Passo 3: resolva o resto com um índice

A busca 4 não tem usuário. Crie um índice (GSI) com outras chaves, e preencha só nos pedidos abertos:

| Item | GSI1PK | GSI1SK |
|---|---|---|
| Pedido aberto | `OPEN` | `2026-12-24#77` |
| Pedido fechado | (não tem) | |

No meu teste, com 5.000 pedidos, esta busca consumiu 12 unidades, contra 586 de ler tudo.

### Passo 4: confira os limites

| Pergunta | Limite |
|---|---|
| Um item pode crescer sem parar? | 400 KB |
| Uma partição recebe muito tráfego? | 1.000 escritas e 3.000 leituras por segundo |
| A busca do índice pode vir atrasada? | o índice não tem leitura forte |

No passo 3, `OPEN` é uma partição para a loja inteira. Com milhares de pedidos por segundo, divida: `OPEN#0` a `OPEN#9`, e busque nas dez.

### Passo 5: teste antes de criar

O *DynamoDB Local* devolve as unidades de cada busca com `ReturnConsumedCapacity: "TOTAL"`. Escreva um teste por linha da tabela do passo 1. A ferramenta gratuita *NoSQL Workbench* ajuda a desenhar.

### E quando aparece uma busca nova?

Vai aparecer. É comum que um índice resolva: veja `dynamodb-migration-strategies-for-single-table-design`. Se aparecem buscas novas toda semana, prefira SQL.

## Trade-offs

- **Dado repetido é normal aqui.** O nome do cliente é copiado para o pedido. Decida, para cada cópia, se ela precisa ser atualizada.
- **A chave não pode ser mudada** em um item que existe: é preciso apagar e criar. Não coloque nela nada que muda, como o e-mail.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 7, "How to approach data modeling in DynamoDB", p. 127-149](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, Best Practices for Designing and Architecting with DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/best-practices.html) - doc
- [AWS Documentation, NoSQL Design for DynamoDB (identify access patterns first)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-general-nosql-design.html) - doc
- [AWS Documentation, Best Practices for Using Secondary Indexes in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-indexes.html) - doc
- [AWS Documentation, PartiQL for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ql-reference.html) - doc
- [AWS Documentation, NoSQL Workbench for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/workbench.html) - doc

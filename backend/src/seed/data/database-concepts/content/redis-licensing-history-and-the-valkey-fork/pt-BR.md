---
version: 1.1
updatedAt: 2026-12-24
title: "Histórico de Licenciamento do Redis e o Fork Valkey"
summary: O que mudou na licença do Redis, o que é o Valkey e a partir de qual versão não dá mais para trocar entre os dois.
---
## Objective

Em 2024, o Redis deixou de ser software livre, e parte da comunidade criou o **Valkey**. Em 2025, o Redis voltou a ter uma licença livre, mas diferente. Esta lição resume o que mudou e testa o que importa na prática: dá para trocar de um para o outro? A resposta depende da versão que você tem hoje.

## Use Cases

- Escolher entre Redis e Valkey para um projeto novo.
- Saber se a licença afeta a sua empresa.
- Planejar uma troca entre os dois sem perder dados.

## Deep Dive

Testei com Redis 8.12 e Valkey 9.2.

### O que aconteceu

| Data | Evento |
|---|---|
| 2009 a 2024 | Redis com a licença BSD, sem restrições na prática |
| 20 de março de 2024 | a partir da versão 7.4, RSALv2 ou SSPLv1: não são consideradas open source |
| 28 de março de 2024 | a Linux Foundation lança o Valkey, a partir do Redis 7.2.4, com BSD |
| 1º de maio de 2025 | o Redis 8 acrescenta a AGPLv3 como terceira opção |

### A licença afeta você?

| Você | Redis 8 | Valkey |
|---|---|---|
| Usa dentro da sua aplicação | sem problema, em geral | sem problema |
| Vende Redis como serviço | leia as três licenças com um advogado | livre |
| Modifica o Redis e o oferece pela rede | a AGPL exige publicar as mudanças | livre |
| Empresa que proíbe AGPL | precisa escolher outra das opções | livre |

Isto é um resumo, e não um conselho jurídico.

### Dá para trocar de um para o outro?

Salvei dados em um e abri o mesmo arquivo no outro:

| De | Para | Resultado |
|---|---|---|
| Redis 7.2 | Valkey 9 | **funciona** |
| Redis 7.2 | Redis 8 | **funciona** |
| Redis 8 | Valkey 9 | não inicia: `Fatal error loading the DB` |
| Valkey 9 | Redis 8 | não inicia: `Fatal error loading the DB` |

Ligar o Valkey como réplica do Redis 8 também não funcionou, nem o `MIGRATE`: `DUMP payload version or checksum are wrong`.

**Sair do 7.2 para um dos dois é fácil. Depois disso, trocar de lado exige copiar chave por chave**, com um programa que lê os valores com comandos normais e os escreve do outro lado.

### O que cada um tem

Os comandos básicos são os mesmos, e as bibliotecas de cliente costumam funcionar com os dois. Verifiquei os mais novos no Valkey 9.2:

| | Redis 8.12 | Valkey 9.2 |
|---|---|---|
| `SET ... IFEQ`, `HEXPIRE`, `XACKDEL` | sim | sim |
| JSON (`JSON.SET`) | incluído | não na imagem básica |
| Vetores (`VADD`) | incluído | não |

No Valkey, JSON, busca e filtros de Bloom são módulos separados.

### Como escolher

- **Você usa um serviço de nuvem:** veja o que ele oferece e compare os preços. AWS e Google têm Valkey.
- **Você precisa de JSON, busca ou vetores prontos:** Redis 8.
- **Você quer só cache, filas e contadores,** ou a licença mais simples: Valkey.
- **Você está no Redis 7.2 ou anterior:** escolha com calma, mas **antes** de atualizar. É o último ponto em que os dois caminhos estão abertos.

## Trade-offs

- **Os dois se afastam a cada versão.** Se você pode querer trocar, use só os comandos comuns.
- **Fixe a versão completa da imagem.** `redis:latest` pode cruzar o ponto sem volta sozinho.
- **Faça um backup antes de qualquer troca** e teste abri-lo do outro lado.

## Documentation Links

- [Redis Blog: Redis Adopts Dual Source-Available Licensing (March 20, 2024)](https://redis.io/blog/redis-adopts-dual-source-available-licensing/) - doc
- [Redis Blog: Redis is now available under the AGPLv3 open source license (May 1, 2025)](https://redis.io/blog/agplv3/) - doc
- [Redis: Licenses overview](https://redis.io/legal/licenses/) - doc
- [Linux Foundation Press Release: Linux Foundation Launches Open Source Valkey Community (March 28, 2024)](https://www.linuxfoundation.org/press/linux-foundation-launches-open-source-valkey-community) - doc
- [Valkey GitHub: GOVERNANCE.md](https://github.com/valkey-io/valkey/blob/unstable/GOVERNANCE.md) - doc
- [Valkey: official site](https://valkey.io/) - doc
- [TechCrunch: Why AWS, Google and Oracle are backing the Valkey Redis fork](https://techcrunch.com/2024/03/31/why-aws-google-and-oracle-are-backing-the-valkey-redis-fork/) - doc

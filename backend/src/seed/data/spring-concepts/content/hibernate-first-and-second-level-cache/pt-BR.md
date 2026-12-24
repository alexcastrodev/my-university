---
version: 1.2
updatedAt: 2026-12-24
summary: Os dois caches do Hibernate, o valor antigo que uma consulta devolve e o update em massa que foi desfeito.
title: Cache de Primeiro e de Segundo Nível do Hibernate
---
## Objective

O Hibernate tem dois caches. O primeiro está sempre ligado e pode dar um valor antigo sem avisar. O segundo você liga, e ele evita ir ao banco, mas não percebe mudanças feitas por SQL. Esta lição provoca as duas situações e mostra como sair delas.

## Use Cases

- Entender por que o objeto não mudou depois de um `update`.
- Evitar buscar os mesmos países milhares de vezes.
- Decidir se o segundo nível vale a pena.

## Deep Dive

Rodei tudo com Hibernate 7.4 e PostgreSQL 17, contando os comandos SQL.

### Primeiro nível: dentro da transação

| Duas vezes na mesma transação | SQL |
|---|---|
| `find(Product.class, 1)` | **1** |
| `from Product where id = 1` | **2** |

O `find` olha o cache primeiro. Uma consulta sempre vai ao banco. Mas, nos dois, você recebe o **mesmo objeto**.

### O valor antigo

Carreguei um produto. Outro programa mudou o preço para 999. Fiz a **consulta** de novo:

| | Preço |
|---|---|
| No banco | 999 |
| O que a consulta devolveu | **2, o antigo** |
| Depois de `refresh(product)` | 999 |

A consulta foi ao banco, trouxe 999, e o Hibernate descartou, porque já tinha o objeto na memória. É de propósito: dentro de uma transação, um objeto não muda sozinho.

### O update em massa que foi desfeito

Um `update` em JPQL vai direto ao banco e não muda os objetos carregados:

```java
Product p = em.find(Product.class, 4L);
p.setPrice(1);
em.createQuery("update Product p set p.price = 500 where p.id = 4").executeUpdate();
p.setName("new");
// no fim da transação, o preço no banco é 1
```

O 500 se perdeu: ao salvar o nome, o Hibernate escreveu todas as colunas do objeto, com o preço antigo. No Spring Data, peça a limpeza:

```java
@Modifying(flushAutomatically = true, clearAutomatically = true)
@Query("update Product p set p.price = :price where p.category = :category")
int updatePrice(int price, String category);
```

### Segundo nível: entre transações

```java
@Entity
@Cacheable
@Cache(usage = CacheConcurrencyStrategy.READ_WRITE)
class Country { ... }
```

Ele precisa de uma biblioteca, como o `hibernate-jcache` com o Caffeine, e da configuração `hibernate.cache.region.factory_class=jcache`.

| `find` de um país, em outra transação | SQL |
|---|---|
| Sem o segundo nível | 1 |
| Com ele | **0** |

Depois mudei o nome com um `update` por **SQL**, fora do Hibernate. O `find` continuou dando o nome antigo. O mesmo acontece com um script, outra aplicação, ou um segundo servidor com o próprio cache em memória. Coloque um prazo, e use só em dados que quase nunca mudam.

### Cache de consultas

Ele guarda o resultado de uma consulta, se você pedir (`setHint("org.hibernate.cacheable", true)`). A segunda vez foi com 0 SQL. Mas **qualquer** mudança na tabela descarta tudo: inseri um país que nem estava no resultado, e a consulta seguinte foi ao banco de novo. Em uma tabela com escritas constantes, ele só atrapalha.

### Antes de ligar o segundo nível

1. Procure consultas repetidas (N+1). Quase sempre é o problema real.
2. Veja se um índice resolve.
3. Considere o `@Cacheable` do Spring no serviço: ele guarda a resposta pronta, e você decide quando apagar.

## Trade-offs

- **Uma transação longa acumula objetos na memória.** Para muitas linhas, chame `clear()` em lotes, ou use uma projeção.
- **Com vários servidores,** use um cache compartilhado (Redis) ou um prazo curto.
- **Meça:** `hibernate.generate_statistics=true` mostra acertos e erros. Não deixe ligado sem necessidade.

## Documentation Links

- [Hibernate ORM User Guide — Caching](https://docs.jboss.org/hibernate/orm/current/userguide/html_single/Hibernate_User_Guide.html#caching) — doc
- [Jakarta Persistence API — EntityManager.find](https://jakarta.ee/specifications/persistence/3.2/apidocs/jakarta.persistence/jakarta/persistence/EntityManager.html) — doc
- [Thorben Janssen — JPQL, Criteria API and Native Queries (Coffee with Thorben)](https://thorben-janssen.com/coffee-with-thorben/) — doc

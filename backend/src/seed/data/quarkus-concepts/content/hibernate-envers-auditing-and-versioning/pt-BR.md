---
version: 1.1
updatedAt: 2026-12-24
title: "Hibernate Envers: Auditoria e Versionamento"
summary: "Quem mudou este preço, e quanto era antes? Com uma anotação, o Envers guarda todo o histórico. Menos um tipo de mudança, que passou sem deixar rastro."
---
## Objective

"Este produto custava 10 ontem. Quem mudou?" Com o **Envers**, a resposta está no banco. Você adiciona a extensão `quarkus-hibernate-envers` e uma anotação:

```java
@Entity
@Audited
public class Product {
    @Id @GeneratedValue Long id;
    String name;
    int price;

    @NotAudited String note;      // mudanças aqui não importam
}
```

Criei um produto, mudei o preço e apaguei. Isto ficou guardado, em uma tabela separada:

| Revisão | O que aconteceu | Preço |
|---|---|---|
| 1 | Criado | 10 |
| 2 | Alterado | 12 |
| 3 | Apagado | (vazio) |

Esta lição mostra como consultar o histórico, e quais mudanças **não** entram nele.

## Use Cases

- Saber quem mudou algo, e quando.
- Mostrar uma versão antiga de um contrato ou de um preço.
- Regras que obrigam a guardar o histórico.

## Deep Dive

Rodei tudo com Quarkus 4.0 e PostgreSQL 18.

### Consultando

```java
AuditReader history = AuditReaderFactory.get(em);

history.getRevisions(Product.class, id);           // [1, 2, 3]
history.find(Product.class, id, 1).price;          // 10, como era no começo
```

### O que não entra no histórico

Entre as revisões 2 e 3, fiz mais uma coisa:

```java
em.createQuery("update Product set price = 99 where id = :id")
```

O preço virou 99, e o histórico **não sabe de nada**. O Envers observa os objetos que mudam, e um `update` em JPQL vai direto ao banco.

| Mudança | Fica guardada? |
|---|---|
| `product.price = 12` em uma transação | Sim |
| Só um campo `@NotAudited` | Não, de propósito |
| `update` ou `delete` em JPQL ou em SQL | **Não** |
| Outro programa, direto no banco | **Não** |

Se o histórico é uma exigência legal, pense em um trigger no banco, que vê tudo.

### Quem fez

Por padrão, só o número e a hora ficam guardados. Para guardar o usuário, crie a sua própria revisão:

```java
@Entity
@RevisionEntity(WhoListener.class)
public class Revision {
    @Id @GeneratedValue @RevisionNumber int id;
    @RevisionTimestamp long timestamp;
    String username;
}

public class WhoListener implements RevisionListener {
    public void newRevision(Object revision) {
        ((Revision) revision).username = currentUser();
    }
}
```

### Guardando os últimos valores ao apagar

Ao apagar, os campos ficaram vazios. Para mantê-los:

```properties
quarkus.hibernate-orm.unsupported-properties."org.hibernate.envers.store_data_at_delete"=true
```

Não rodei essa opção. O Quarkus a chama de "unsupported" porque não testa cada propriedade do Hibernate.

## Trade-offs

- **Gravar fica mais lento**: inserir 4 mil registros levou 408 ms com auditoria, e 150 sem. Audite só o que importa.
- **A tabela só cresce**: ninguém a limpa. Decida por quanto tempo guardar.
- **Duas tabelas nas migrações**: uma coluna nova precisa ir para `Product` e para `Product_AUD`.
- **Os dados pessoais ficam lá**: apagar um cliente não apaga o histórico. Lembre-se disso se alguém pedir para apagar os próprios dados.

## Documentation Links

- [Usando Hibernate ORM e Jakarta Persistence: seção Envers](https://quarkus.io/guides/hibernate-orm) (guia do Quarkus cobrindo a extensão `quarkus-hibernate-envers` e `@Audited`)
- [Hibernate Envers](https://hibernate.org/orm/envers/) (visão geral oficial do Hibernate Envers, uso do `@Audited`, e capacidades do `AuditReader`)

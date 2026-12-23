---
version: 1.0
updatedAt: 2026-12-23
title: "Associações em JPA: cascade e orphanRemoval"
summary: "Remover um item de um pedido pode custar 3 ou 13 comandos SQL, conforme uma anotação. Quem é o dono da relação, por que ManyToMany pede Set, e o OneToOne LAZY que faz 51 consultas."
---
## Objective

Mapear relações entre entidades sem pagar por SQL que você não pediu. O mesmo pedido com dez itens pode custar 14 ou 24 comandos, conforme **uma anotação**.

## Use Cases

- Um pedido e os seus itens, um post e as suas tags, uma pessoa e um passaporte.
- Entender por que salvar uma lista apaga e insere tudo de novo.
- Revisar um mapeamento antes de ele ir para produção.

## Deep Dive

### A tabela tem um só dono

No banco, a relação é **uma coluna**: `item.order_id`. Em Java pode haver dois lados, `order.items` e `item.order`. O JPA precisa saber qual deles grava a coluna: é o **lado dono**, quase sempre o `@ManyToOne`. O outro diz `mappedBy`, que significa "olhe lá".

```java
@Entity
class Order {
    @Id @GeneratedValue Long id;

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Item> items = new ArrayList<>();

    void add(Item item)    { items.add(item);    item.order = this; }
    void remove(Item item) { items.remove(item); item.order = null; }
}

@Entity
class Item {
    @Id @GeneratedValue Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    Order order;
}
```

Os métodos `add` e `remove` mantêm os dois lados iguais. Adicionar só na lista falhou com `not-null property references a null or transient value`. Se a coluna aceitasse nulo seria pior: gravaria sem a relação e sem erro.

### Três formas de mapear, três contas

Um pedido com 10 itens, comandos SQL contados pelo Hibernate:

| Mapeamento | Salvar | Remover 1 item |
|---|---|---|
| `@OneToMany` sozinho | 24 | **13** |
| `@OneToMany` + `@JoinColumn` | 24 | 4 |
| bidirecional com `mappedBy` | **14** | 3 |

- **Sozinho**, sem mais nada, cria uma terceira tabela. Para remover um item, apaga todas as linhas daquele pedido e insere as 9 que ficam.
- Com **`@JoinColumn`**, insere cada item sem o pedido e depois faz um `UPDATE` para preencher a coluna.
- Com **`mappedBy`**, o item já nasce com o pedido.

E há uma quarta, muitas vezes a melhor: **não ter a lista**. Só o `@ManyToOne`, e uma consulta quando você precisar dos itens. Adicionar um item custou 1 comando, sem carregar os outros.

### Cascade e orphanRemoval

- **`cascade`** repete nos filhos o que você faz com o pai: salvar, apagar.
- **`orphanRemoval`** apaga o filho que saiu da lista.

Use os dois só quando o filho não existe sem o pai. Nunca em um `@ManyToOne` com `CascadeType.REMOVE`: apagar um item apagaria o pedido. Nem em um `@ManyToMany`: apagar um post apagaria as tags que outros usam.

Apagar um pedido com 10 itens custou 13 comandos, um por item. Para milhares, use um `DELETE` em JPQL ou `ON DELETE CASCADE` no banco.

### ManyToMany: Set, não List

Remover 1 das 20 tags de um post:

| Tipo | SQL |
|---|---|
| `List<Tag>` | **22**: apaga todas e insere 19 |
| `Set<Tag>` | 3 |

Com uma `List`, que aceita repetição, o Hibernate não sabe qual linha apagar. Se a relação tem uma data ou um autor, ela deixa de ser um `@ManyToMany`: crie a entidade `PostTag`.

### OneToOne: o LAZY que não é

```java
@OneToOne(mappedBy = "person", fetch = FetchType.LAZY)
Passport passport;
```

Listar 50 pessoas fez **51 consultas**, mesmo com `LAZY`. No lado sem a coluna, o Hibernate precisa saber se o campo é nulo ou não e, para saber, consulta. Listar os 50 passaportes, que têm a coluna, fez 1.

Solução: mantenha só o lado dono, com `@MapsId`, e busque o passaporte pelo mesmo id da pessoa.

### Regras comuns

- `@ManyToOne` e `@OneToOne` são `EAGER` por padrão. Escreva sempre `LAZY`, e traga o que precisa na consulta (veja `jpa-fetching-n-plus-one-entity-graphs-and-open-in-view`).
- Não coloque as relações em `toString` nem em `hashCode`: dispara consultas ou entra em laço infinito. Cuidado com o `@Data` do Lombok.
- Não devolva entidades no JSON.

### Descubra no seu projeto

```properties
spring.jpa.properties.hibernate.generate_statistics=true
```

E em um teste, `statistics.getPrepareStatementCount()` permite derrubar o build quando uma mudança aumenta o número de comandos.

## Trade-offs

- **O bidirecional exige disciplina.** São dois lados para manter iguais. Sem os métodos auxiliares, é uma fonte de defeitos.
- **Uma lista na entidade convida a carregar tudo.** Um cliente com 50 mil pedidos não deveria ter `getOrders()`.
- **`cascade = ALL` esconde o que é apagado.** Em dados importantes, prefira apagar explicitamente, ou marcar como inativo.
- **Se as relações atrapalham mais do que ajudam**, Spring Data JDBC ou SQL puro são escolhas legítimas.

## Documentation Links

- [Hibernate ORM User Guide](https://docs.hibernate.org/stable/orm/userguide/html_single/) - doc
- [Jakarta Persistence 3.2](https://jakarta.ee/specifications/persistence/3.2/) - doc

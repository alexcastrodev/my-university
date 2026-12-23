---
version: 1.0
updatedAt: 2026-12-23
title: "Domain-Driven Design: bounded contexts"
summary: "A mesma palavra significa coisas diferentes em cada área da empresa. Como achar esses limites, traduzir o modelo de um sistema externo em uma só classe, e onde o DDD não vale a pena."
---
## Objective

Entender a parte do Domain-Driven Design que decide a arquitetura: a mesma palavra significa coisas diferentes em partes diferentes de uma empresa, e cada parte merece o próprio modelo. O limite dentro do qual uma palavra tem um só significado é um **bounded context** (contexto delimitado).

## Use Cases

- A classe `Customer` tem 60 campos, e cada time usa 8 deles.
- Decidir onde separar módulos ou serviços.
- Integrar com um sistema legado ou uma API externa sem deixar o modelo deles invadir o seu.

## Deep Dive

### Uma palavra, três significados

| Área | O que é um "produto" |
|---|---|
| Catálogo | nome, fotos, descrição, categoria |
| Estoque | código, localização, quantidade, peso |
| Faturamento | código fiscal, preço, alíquota |

A tentativa comum é um `Product` com tudo. Cada área acrescenta os seus campos, metade fica nula dependendo de quem carregou, e mudar o peso exige falar com o faturamento.

A proposta de Eric Evans é aceitar a diferença:

```java
package shop.catalog;    record Product(Sku sku, String name, List<Photo> photos) { }
package shop.inventory;  record StockItem(Sku sku, Location location, int quantity, Grams weight) { }
package shop.billing;    record TaxableItem(Sku sku, TaxCode code, Money price) { }
```

Elas compartilham só a identidade (`Sku`). Parece duplicação, mas não é: são conceitos diferentes que tinham o mesmo nome.

### Linguagem ubíqua

Dentro de um contexto, o código usa as palavras de quem conhece o assunto. Se o faturamento diz "dar baixa em uma fatura", o método é `writeOff()`, não `setStatus(7)`.

O teste prático: leia um método em voz alta para alguém do negócio. Se você precisar traduzir, há um nome errado, e um lugar por onde um defeito pode entrar.

### Como achar os limites

- **A mesma palavra com significados diferentes**: há uma fronteira.
- **Palavras diferentes para a mesma coisa**: talvez seja um só contexto dividido em dois.
- **Quem pede as mudanças?** Cada fonte de pedidos tende a ser um contexto.
- **O que precisa estar consistente na hora?** O que muda na mesma transação fica junto.

Comece com módulos na mesma aplicação. Mover uma fronteira entre pacotes é uma refatoração. Entre serviços, é um projeto (veja `spring-modulith-application-modules-and-verification`).

### Como os contextos conversam

| Relação | O que acontece |
|---|---|
| **Cliente e fornecedor** | quem fornece planeja as mudanças com quem usa |
| **Conformista** | você aceita o modelo do outro como é |
| **Camada anticorrupção** | você traduz na entrada |
| **Linguagem publicada** | um formato estável e documentado: eventos, uma API pública |
| **Núcleo compartilhado** | um pedaço pequeno de código é dos dois, e só muda com acordo |

A mais útil no dia a dia é a camada anticorrupção. O fornecedor envia isto:

```json
{ "cust_no": "00042", "st": "A", "bal": "1050", "cur": "986" }
```

E uma só classe conhece esse formato:

```java
class LegacyCustomers implements Customers {
    public Customer find(CustomerId id) {
        var r = client.get("%05d".formatted(id.value()));
        return new Customer(id, r.st().equals("A") ? ACTIVE : BLOCKED,
                            Money.ofCents(Long.parseLong(r.bal()), currency(r.cur())));
    }
}
```

O `"st": "A"` não passa desta classe. Quando o fornecedor muda, só um arquivo muda.

### Estratégico e tático

O livro tem duas metades. A **estratégica**, desta lição, decide as fronteiras. A **tática** dá peças de construção: entidade, objeto de valor, agregado, repositório, evento de domínio.

Muitos times adotam só a segunda e acabam com um `AbstractAggregateRoot` em um sistema sem nenhuma regra de negócio. Se for usar só uma metade, use a primeira.

Duas das peças valem a pena quase em todo lugar:

- **Objeto de valor**: `Money`, `Email`, `Sku`. Em Java, um `record` com validação (veja `parse-dont-validate`).
- **Agregado**: o grupo de objetos que muda em uma só transação, sempre por uma só entrada. O pedido e os seus itens, sim. O pedido e o cliente, não: guarde só o `customerId`.

### Onde investir

Evans separa as áreas pelo valor:

- **Núcleo (core)**: o que diferencia a empresa. As melhores pessoas e o modelo mais rico vão aqui.
- **Suporte**: necessário, mas não diferencia. Faça simples.
- **Genérico**: todo mundo tem. Compre: autenticação, pagamento, e-mail.

Aplicar o método inteiro a um cadastro de usuários é o erro mais comum.

## Trade-offs

- **Duplicação e conversão.** Três classes em vez de uma. Compensa quando as áreas mudam em ritmos diferentes.
- **Dados distribuídos entre contextos demoram a concordar.** O nome mudado no catálogo chega depois ao faturamento. O negócio precisa aceitar isso (veja `event-sourcing-and-cqrs`).
- **Exige acesso a quem conhece o assunto.** Sem conversa com o negócio, você só tem uma nova estrutura de pastas.
- **Os limites mudam.** A primeira divisão vai estar errada em algum ponto. Por isso, comece com fronteiras baratas de mover.

## Documentation Links

- [Eric Evans: Domain-Driven Design Reference](https://www.domainlanguage.com/ddd/reference/) - doc
- [Martin Fowler: Bounded Context](https://martinfowler.com/bliki/BoundedContext.html) - doc
- [Martin Fowler: Domain Driven Design](https://martinfowler.com/bliki/DomainDrivenDesign.html) - doc

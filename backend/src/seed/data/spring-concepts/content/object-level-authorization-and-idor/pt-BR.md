---
version: 1.0
updatedAt: 2026-12-23
title: "Autorização por objeto: o usuário que troca o id"
summary: "Autenticada e com o papel certo, a Ana leu 990 faturas de outra pessoa só trocando o número na URL. Como filtrar na consulta, por que o @PostAuthorize devolveu 403 e gravou assim mesmo, e o teste que acha os endpoints esquecidos."
---
## Objective

Garantir que quem está logado só alcance os **próprios** dados. Papéis respondem "esta pessoa pode ver faturas?". Falta "pode ver **esta** fatura?". É o primeiro item da lista da OWASP para APIs (*Broken Object Level Authorization*), também conhecido pelo nome antigo, IDOR.

## Use Cases

- Qualquer endpoint com um id no caminho, na query ou no corpo.
- Aplicações com vários clientes no mesmo banco.
- Revisar uma API que já tem `hasRole` em todo lugar e parece protegida.

## Deep Dive

### A falha

```java
@GetMapping("/invoices/{id}")
Invoice get(@PathVariable long id) {
    return repository.findById(id).orElseThrow(NotFound::new);
}
```

Há login, há papel, e o `anyRequest().authenticated()` está lá. A usuária `ana`, dona de 10 faturas, pediu os ids de 1 a 1.100:

| | 200 | Faturas de outra pessoa |
|---|---|---|
| `findById(id)` | 1.000 | **990** |
| `findByIdAndOwner(id, usuário)` | 10 | 0 |

Nenhuma ferramenta de ataque: um laço. E nada aparece no log, porque todas as respostas foram 200.

### Coloque o dono na consulta

```java
interface Invoices extends JpaRepository<Invoice, Long> {
    Optional<Invoice> findByIdAndOwner(Long id, String owner);
}

@GetMapping("/invoices/{id}")
Invoice get(@PathVariable long id, Authentication user) {
    return repository.findByIdAndOwner(id, user.getName()).orElseThrow(NotFound::new);
}
```

O que é de outra pessoa nunca é carregado, então não tem como vazar em um log, em uma mensagem de erro ou em uma linha de código mais abaixo. O dono vem da **autenticação**, nunca de um parâmetro da requisição.

### 404 ou 403

Com a consulta acima, a fatura de outra pessoa responde **404**, igual a uma que não existe. Com uma checagem depois de carregar, responde 403, e o mesmo laço recebeu:

> 200 = 10, **403 = 990**, 404 = 100

Ninguém leu nada, mas a diferença entre 403 e 404 contou quantas faturas existem. Prefira 404 para o que o usuário nem deveria saber que existe. O 403 é bom quando ele já sabe: um documento do próprio time, que pode ver e não editar.

### O `@PostAuthorize` não desfaz

```java
@Transactional
@PostAuthorize("returnObject.owner == authentication.name")
public Invoice changeNote(long id, String note) {
    var invoice = repository.findById(id).orElseThrow(NotFound::new);
    invoice.setNote(note);
    return invoice;
}
```

A Ana tentou alterar a fatura de outra pessoa:

| | |
|---|---|
| Resposta | **403** |
| No banco | **a nota que ela escreveu** |

Aconteceu com e sem `@Transactional`. A checagem vem depois do método, e por padrão fica **fora** da transação, que já foi confirmada. O teste que só olha o status passa.

Use `@PostAuthorize` só para leitura. Para escrita, busque com o dono antes, ou coloque a condição no próprio comando:

```sql
UPDATE invoice SET note = ? WHERE id = ? AND owner = ?   -- 0 linhas: 404
```

### O id aninhado

```java
@GetMapping("/invoices/{id}/items/{item}")
Item get(@PathVariable long id, @PathVariable long item, Authentication user) {
    repository.findByIdAndOwner(id, user.getName()).orElseThrow(NotFound::new);
    return items.findById(item).orElseThrow(NotFound::new);   // de qual fatura?
}
```

Ele confere a fatura e esquece que o item precisa ser **daquela fatura**. `GET /invoices/1/items/500`, com a 1 sendo da Ana e o 500 de outra pessoa, devolveu o item. A consulta precisa ligar tudo:

```java
@Query("""
    select t from Item t join Invoice i on i.id = t.invoiceId
    where t.id = :item and i.id = :invoice and i.owner = :owner""")
Optional<Item> findMine(long item, long invoice, String owner);
```

### Onde mais o id aparece

- **No corpo:** `{"invoiceId": 500}` em um `POST /payments`.
- **Em uma lista:** `POST /invoices/export` com `[1, 2, 500]`. Confira se a quantidade encontrada é igual à pedida.
- **Em outro formato da mesma coisa:** o PDF, o CSV, a prévia, o link do arquivo.
- **Em um campo que não deveria ser aceito:** `{"owner": "ana"}` em uma atualização. Receba um record só com os campos que podem mudar, nunca a entidade.
- **Em filas e tarefas agendadas**, que rodam sem um usuário logado.

### O teste que acha os esquecidos

A falha é uma **ausência**, então ninguém a vê em uma revisão. Faça o teste percorrer todas as rotas:

```java
@Autowired RequestMappingHandlerMapping requestMappingHandlerMapping;

@Test
void nobodyReadsWhatBelongsToOthers() {
    requestMappingHandlerMapping.getHandlerMethods().keySet().stream()
        .filter(m -> m.getMethodsCondition().getMethods().contains(RequestMethod.GET))
        .flatMap(m -> m.getPatternValues().stream())
        .filter(p -> p.contains("{"))
        .forEach(p -> assertThat(statusAs("ana", withIdsOfRui(p))).as(p).isEqualTo(404));
}
```

Na aplicação de exemplo, com 6 rotas com id, ele apontou 4 problemas: a fatura sem checagem, o **PDF** da mesma fatura, o item aninhado, e o 403 que revela a existência. Um endpoint novo entra no teste sem ninguém precisar lembrar.

Nas rotas aninhadas, teste também a mistura: a sua fatura com o item de outra pessoa. Foi a única combinação que encontrou aquela falha.

### Uma segunda camada

Com muitas tabelas e muita gente escrevendo consultas, alguém vai esquecer o filtro. O PostgreSQL pode aplicá-lo sozinho, com *Row-Level Security* (veja `postgresql-row-level-security`): uma consulta sem o filtro volta vazia, em vez de completa.

## Trade-offs

- **UUID não é autorização.** Ele dificulta adivinhar, mas ids vazam em links, logs, capturas de tela e na própria API. É bom como complemento.
- **Dono na consulta ou um serviço central?** Para "a linha é minha", a consulta basta. Com compartilhamento, times e herança, repetir a regra em cada consulta leva a erros: veja `authorization-models-rbac-abac-rebac-and-policy-engines`.
- **O suporte precisa ver tudo.** Crie endpoints separados, com papel próprio e registro de auditoria. Um `if (isAdmin)` em cada consulta vira a próxima falha.
- **Registre as recusas.** Muitos 404 do mesmo usuário em ids seguidos é alguém percorrendo o seu banco.
- **Caches esquecem o usuário.** Se a chave é só o id, a resposta da primeira pessoa vai para a segunda.

## Documentation Links

- [OWASP API Security Top 10, API1:2023 Broken Object Level Authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/) - doc
- [OWASP: Insecure Direct Object Reference Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html) - doc
- [Spring Security: Method Security](https://docs.spring.io/spring-security/reference/servlet/authorization/method-security.html) - doc

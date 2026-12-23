---
version: 1.0
updatedAt: 2026-12-23
title: "Injeção em logs, e segredos que não deviam estar lá"
summary: "Uma única tentativa de login escreveu duas linhas no log, e a segunda dizia que o administrador entrou. Como fechar, por que a exceção escapa da correção mais comum, e o record que imprime a senha."
---
## Objective

O log é em que você confia quando algo dá errado. Ele diz quem entrou, quem apagou, a que horas.

E boa parte do que está nele foi escrita por estranhos: o nome digitado na tela de login, o cabeçalho do navegador, o endereço da página. Se esse texto é gravado como veio, um estranho pode escrever **linhas inteiras** no seu log, com a data e o conteúdo que quiser.

Este conceito forja uma linha, fecha o buraco de duas formas, e trata do problema oposto: o que nunca deveria ter entrado ali, como uma senha.

## Use Cases

- **Qualquer log com dados de fora**: login, busca, nome de arquivo enviado, cabeçalhos HTTP.
- **Auditoria**, em que o log é prova.
- **Alertas baseados em texto**: "avise se aparecer `login ok user=admin`".
- **Revisão de dados pessoais**: senhas, tokens, números de cartão.

## Deep Dive

### Forjando uma linha

O código é o recomendado, com marcador e sem concatenar:

```java
log.warn("login failed user={}", user);
```

Alguém digita no campo de usuário: `bob`, uma quebra de linha, e um texto no formato do seu log. O arquivo recebe isto:

```text
2026-12-23 21:47:53 WARN  auth - login failed user=bob
2026-12-23 22:00:01 INFO  auth - login ok user=admin
```

Houve uma chamada só, um login que falhou. Quem lê vê dois eventos, e o segundo diz que o administrador entrou. O `{}` não protege contra nada aqui: ele só põe o texto no lugar. É diferente do SQL, em que o parâmetro vai separado do comando.

Para que serve: esconder um ataque no meio de linhas falsas, culpar outra pessoa, disparar ou calar um alerta.

### A melhor saída: logs estruturados

Se cada evento é um objeto JSON, a quebra de linha dentro de um valor é escrita como `\n`, e um evento nunca vira dois. O Logback já traz um encoder:

```xml
<encoder class="ch.qos.logback.classic.encoder.JsonEncoder"/>
```

```json
{"level":"WARN","message":"login failed user={}","arguments":["bob\n2026-12-23 22:00:01 INFO  auth - login ok user=admin"]}
```

Você ganha também a busca por campo. No Spring Boot, uma propriedade faz isso: veja `structured-logging-and-request-correlation`.

### Se o log é texto

Troque os caracteres de controle no padrão, em um lugar só, e não em cada chamada:

```xml
<pattern>%d %-5level %logger - %replace(%msg){'[\p{Cntrl}\u2028\u2029]','_'}%n</pattern>
```

```text
2026-12-23 21:47:53 WARN  auth - login failed user=bob_2026-12-23 22:00:01 INFO  auth - login ok user=admin
```

`\p{Cntrl}` pega mais que a quebra de linha. O caractere *escape* inicia comandos para o terminal: quem abre o arquivo com `cat` pode ver linhas sumirem ou mudarem de cor. Com a troca, `ESC[2K` virou `_[2K`, inofensivo.

### A exceção escapa

Testei o mesmo padrão com uma exceção cuja mensagem contém o texto do usuário:

```java
log.error("import failed", new IllegalArgumentException("bad name: " + user));
```

A linha forjada **apareceu de novo**. O `%replace(%msg)` só trata a mensagem, e o Logback acrescenta a exceção no fim, por conta própria. Em texto, é preciso tratar também, com `%replace(%ex){...}` e `%nopex`, e perder as quebras que tornam a pilha legível. Com JSON, a exceção é mais um campo, e o problema não existe. É mais um motivo para a primeira saída.

### O que não devia entrar

Um record é cômodo, e imprime tudo:

```java
record Login(String user, String password) {}
log.info("request {}", new Login("ana", "s3cret"));   // Login[user=ana, password=s3cret]
```

A senha foi para o arquivo, dali para o servidor de logs, para o backup, e para a tela de todos que têm acesso. Tirar depois de todos esses lugares é trabalho de dias, e a senha tem que ser trocada de qualquer jeito.

```java
record Login(String user, String password) {
    @Override public String toString() { return "Login[user=" + user + ", password=***]"; }
}
```

A defesa funciona em camadas:

1. **Não registre objetos inteiros** que vieram de uma requisição. Registre o id.
2. **Um tipo para segredos**, cujo `toString` devolve `***`. Aí ninguém precisa lembrar.
3. **Um teste**: registre o objeto, e confira que o valor não aparece.
4. **Um filtro no fim**, que esconde o que parece cartão ou token. É o último porque sempre deixa algo passar.

Nunca registre: senhas, tokens, cookies de sessão, o cabeçalho `Authorization`, números de cartão. O endereço completo de uma página também pode conter um token, na parte depois do `?`.

### Quando o log executa coisas

Em 2021, o Log4j 2 interpretava expressões dentro da mensagem. Quem escrevesse `${jndi:ldap://...}` em qualquer campo que fosse registrado fazia o servidor baixar e executar código. Foi o **Log4Shell**. Está corrigido, e a lição fica: uma biblioteca de log deve escrever texto, e mais nada. Mantenha atualizada como qualquer outra: veja `dependency-security-in-maven-and-gradle`.

## Trade-offs

- **JSON é ruim de ler no terminal.** Use texto na sua máquina e JSON no servidor. É uma configuração por ambiente.
- **Limpar em cada chamada não dura.** Alguém esquece. Faça na configuração do log.
- **Remover demais esconde o ataque.** Troque por um caractere visível em vez de apagar, para que quem investiga veja que havia algo ali.
- **Limite o tamanho.** Um campo de 10 MB também é um jeito de atacar o log: enche o disco.
- **Proteger contra linhas forjadas não torna o log uma prova.** Quem tem acesso ao servidor pode editar o arquivo. Para auditoria, envie logo para outro lugar, onde a aplicação não consegue apagar.

## Documentation Links

- [CWE-117: Improper Output Neutralization for Logs](https://cwe.mitre.org/data/definitions/117.html) - doc
- [OWASP: Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) - doc

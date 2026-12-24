---
version: 1.1
updatedAt: 2026-12-24
title: Contrato PasswordEncoder do Spring Security e Estratégias de Encoding
summary: Como o contrato encode()/matches() do PasswordEncoder valida senhas sem nunca reverter um hash, como o DelegatingPasswordEncoder permite que uma aplicação suporte vários algoritmos ao mesmo tempo via um esquema de prefixo, e por que o Argon2 é hoje uma recomendação mais forte do que o trio bcrypt/scrypt/PBKDF2 do livro.
---
## Objective

Um `UserDetailsManager` consegue encontrar um usuário, mas algo ainda precisa
decidir se a senha digitada corresponde à que está armazenada — sem nunca
guardar ou comparar senhas em texto puro. `PasswordEncoder` é o contrato que o
Spring Security usa para essa decisão, e `DelegatingPasswordEncoder` é o que
permite que uma aplicação suporte vários algoritmos de encoding ao mesmo
tempo, em vez de ficar presa a um só para sempre.

## Use Cases

- Armazenar senhas como um hash unidirecional em vez de texto puro, para que
  um vazamento de banco de dados não entregue credenciais utilizáveis.
- Migrar uma aplicação de um algoritmo mais fraco para um mais forte sem um
  reset de senha em massa disruptivo — hashes existentes continuam validando
  sob o algoritmo antigo enquanto novos cadastros recebem o novo.
- Ajustar o custo de um algoritmo de hashing (iterações, memória,
  paralelismo) para equilibrar resistência a força bruta contra latência de
  login aceitável para o seu hardware.

## Deep Dive

### O contrato `PasswordEncoder`

```java
public interface PasswordEncoder {
    String encode(CharSequence rawPassword);
    boolean matches(CharSequence rawPassword, String encodedPassword);
    default boolean upgradeEncoding(String encodedPassword) {
        return false;
    }
}
```

`encode()` cria a forma que é guardada. `matches()` confere uma senha digitada contra ela, e nunca desfaz o hash.

`upgradeEncoding()` responde se um hash guardado é mais fraco que a configuração atual. `BCryptPasswordEncoder(12)` respondeu `true` para um hash criado com 10. Quando é `true`, e existe um bean `UserDetailsPasswordService`, o Spring Security guarda um hash novo logo depois do próximo login com sucesso. Com `InMemoryUserDetailsManager`, que implementa essa interface, um usuário guardado como `{noop}12345` virou `{bcrypt}...` depois do primeiro login.

### Implementações prontas, da mais fraca para a mais forte

- `NoOpPasswordEncoder` — armazena senhas em texto puro. Só é apropriado para
  exemplos descartáveis; nunca para nada real.
- `StandardPasswordEncoder` — baseado em SHA-256, **deprecated**; mantido
  apenas para que aplicações legadas que o usam continuem compilando e
  validando hashes existentes.
- `Pbkdf2PasswordEncoder` — PBKDF2, uma função de derivação de chave lenta;
  uma boa escolha quando certificação FIPS é um requisito.
- `BCryptPasswordEncoder` — bcrypt, ajustável via um parâmetro de
  strength/log-rounds (contagem de iterações = 2^logRounds); o default
  histórico.
- `SCryptPasswordEncoder` — scrypt, uma função memory-hard (custo de CPU,
  custo de memória, paralelização, tamanho de chave, tamanho de salt
  ajustáveis) que resiste melhor a tentativas de cracking com hardware
  customizado (GPU/ASIC) do que bcrypt ou PBKDF2.

```java
PasswordEncoder p1 = new BCryptPasswordEncoder();            // default strength
PasswordEncoder p2 = new BCryptPasswordEncoder(12);           // stronger, slower
PasswordEncoder p3 = new SCryptPasswordEncoder(16384, 8, 1, 32, 64);
// cpuCost, memoryCost, parallelization, keyLength, saltLength
```

### `DelegatingPasswordEncoder`: um encoder, vários algoritmos

Em vez de comprometer todas as senhas do sistema a um único algoritmo para
sempre, `DelegatingPasswordEncoder` prefixa cada hash armazenado com `{id}` e
roteia `matches()` para o encoder correspondente a esse id — assim linhas
diferentes na mesma tabela podem ser hasheadas com algoritmos diferentes:

```java
@Bean
public PasswordEncoder passwordEncoder() {
    Map<String, PasswordEncoder> encoders = new HashMap<>();
    encoders.put("noop", NoOpPasswordEncoder.getInstance());
    encoders.put("bcrypt", new BCryptPasswordEncoder());
    encoders.put("scrypt", new SCryptPasswordEncoder());
    return new DelegatingPasswordEncoder("bcrypt", encoders); // "bcrypt" = default for encode()
}
```

Um hash como `{bcrypt}$2a$10$xn3LI/...` é conferido pelo encoder registrado como `bcrypt`. **Um hash sem prefixo não usa o encoder padrão:** `matches()` lança `IllegalArgumentException`, e o login falha. Se a sua tabela tem hashes antigos sem prefixo, acrescente o prefixo com um `UPDATE`, ou chame `setDefaultPasswordEncoderForMatches(new BCryptPasswordEncoder())`.

Você não precisa montar esse mapa à mão. Este método já registra os algoritmos, com bcrypt como padrão:

```java
PasswordEncoder passwordEncoder = PasswordEncoderFactories.createDelegatingPasswordEncoder();
```

Isso permite trocar de algoritmo sem pedir uma senha nova a todos: os hashes novos usam o novo padrão, e os antigos continuam funcionando por causa do prefixo.

### Tempo de cada algoritmo, e o limite do bcrypt

Média de três chamadas a `encode()` na minha máquina. Meça no seu servidor, porque é ele que atende os logins:

| Encoder | Tempo |
|---|---|
| bcrypt 10 (padrão) | 60 ms |
| bcrypt 12 | 239 ms |
| bcrypt 14 | 963 ms |
| scrypt, `defaultsForSpringSecurity_v5_8()` | 102 ms |
| Argon2, `defaultsForSpringSecurity_v5_8()` | 28 ms |

Cada passo no bcrypt dobra o tempo. O tempo sozinho não diz qual é mais seguro: scrypt e Argon2 também usam muita memória, o que encarece o ataque com placas de vídeo.

**O bcrypt só aceita 72 bytes.** `encode()` com 73 letras lançou `IllegalArgumentException`. Limite o tamanho no formulário de cadastro, e conte bytes, porque uma letra com acento ocupa dois. No `matches()`, uma senha de 73 letras foi aceita contra o hash das 72 primeiras.

## Trade-offs

- **`NoOpPasswordEncoder` e `StandardPasswordEncoder` existem puramente por
  compatibilidade retroativa com código/dados antigos** — a própria
  documentação do Spring Security é explícita que nenhum dos dois deveria
  aparecer numa implementação nova; o SHA-256 do `StandardPasswordEncoder`
  não é mais considerado forte o suficiente sozinho (falta o salt embutido e
  o custo ajustável de bcrypt/scrypt/PBKDF2).
- **bcrypt vs. scrypt vs. PBKDF2 é um trade-off de resistência a hardware,
  não uma escolha de "pegar o mais novo".** A memory-hardness do scrypt
  eleva o custo de cracking com GPU/ASIC mais do que o bcrypt, ao custo de
  ser mais complexo de ajustar corretamente (cinco parâmetros contra o único
  do bcrypt); o PBKDF2 continua sendo a escolha pragmática especificamente
  quando conformidade com FIPS é um requisito obrigatório, independente de
  qual algoritmo é "o melhor".
- **Todo algoritmo adaptativo deveria ser ajustado para custar
  aproximadamente um segundo por verificação no seu próprio hardware** —
  barato demais e o brute-forcing se torna prático; caro demais e a latência
  de login (e a carga do servidor em picos de login) sofre.
- **Livro vs. hoje:** o livro (2020) apresenta bcrypt/scrypt/PBKDF2 como as
  três opções modernas do Spring Security e não enfatiza o
  `Argon2PasswordEncoder` — ele já existia (adicionado no Spring Security
  5.3) mas não era a escolha em destaque na época em que o livro foi
  escrito. A documentação atual do Spring Security agora recomenda o Argon2
  com mais destaque, já que é o algoritmo vencedor da Password Hashing
  Competition; o Spring Security 7.0 introduziu adicionalmente uma família
  paralela de encoders baseados em Password4j
  (`Argon2Password4jPasswordEncoder`, `BcryptPassword4jPasswordEncoder`, e
  outros) como uma implementação alternativa dos mesmos algoritmos.

## Lab

Neste lab você recebe a classe `UserRegistry` com os métodos vazios. Seu trabalho é registrar usuários guardando só a senha **codificada** e autenticá-los depois sem nunca comparar a senha crua. A ideia central é sentir por que `matches()` é o único jeito correto de checar credenciais: o `BCryptPasswordEncoder` embute um salt aleatório, então a mesma senha gera um hash diferente a cada `encode()`.

**O cenário**

Um registro em memória de usuários e senhas, construído sobre qualquer `PasswordEncoder`.

- `UserRegistry`: recebe um `PasswordEncoder` no construtor e mantém um `Map<String, String>` de username para senha codificada. Tem `register`, `authenticate`, `encodedPasswordOf` e a fábrica estática `usingDelegatingEncoder()`.
- `UserRegistryTest`: usa `BCryptPasswordEncoder` e prova, entre outras coisas, que dois `encode()` da mesma senha nunca são iguais e que ainda assim ambos passam em `matches()`.

**O que você vai fazer, passo a passo**

1. **Registrar (TODO-00).** Em `register`, codifique `rawPassword` com `passwordEncoder.encode(...)` e guarde o resultado no mapa, nunca a senha crua.
2. **Autenticar (TODO-01 a TODO-03).** Em `authenticate`, busque a senha codificada do usuário. Se ele nunca foi registrado, devolva `false`. Senão, devolva `passwordEncoder.matches(rawPassword, encodedPassword)`. Não use `==` nem `.equals()` contra o valor codificado: com salt aleatório, isso rejeitaria quase sempre uma senha correta.
3. **Consultar (TODO-04).** Em `encodedPasswordOf`, devolva a senha codificada dentro de um `Optional`, ou `Optional.empty()` quando o usuário não existe.

**Como saber que terminou**

`mvn test` fica verde. Você deve conseguir explicar por que o teste que registra "alice" duas vezes vê dois valores codificados diferentes e mesmo assim `authenticate` retorna `true`.

**Desafios opcionais**

- **TODO-05:** implemente `usingDelegatingEncoder()` com `PasswordEncoderFactories.createDelegatingPasswordEncoder()`. Os valores passam a vir com o prefixo `{bcrypt}`, o que permite à aplicação suportar vários algoritmos ao mesmo tempo. O teste marcado como opcional cobre isso.

**Pré-requisitos:** Spring Framework básico e a diferença entre senha crua e credencial armazenada.

**Como rodar:** clone o repositório, entre em `spring-concepts/spring-security-password-encoding` e rode `mvn test`. Os testes falham com `UnsupportedOperationException` até você resolver os TODOs de `UserRegistry`.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 4, "Dealing with passwords", section 4.1, "Understanding the PasswordEncoder contract", p. 86-96 — doc
- [Spring Security Reference — Password Storage](https://docs.spring.io/spring-security/reference/features/authentication/password-storage.html) — doc
- [Spring Security API — DelegatingPasswordEncoder](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/crypto/password/DelegatingPasswordEncoder.html) — doc
- [Spring Security API — PasswordEncoderFactories](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/crypto/factory/PasswordEncoderFactories.html) — doc

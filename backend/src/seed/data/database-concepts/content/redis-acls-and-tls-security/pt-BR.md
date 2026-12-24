---
version: 1.1
updatedAt: 2026-12-24
title: "ACLs e TLS Nativo no Redis: De requirepass a Controle de Acesso de Verdade"
summary: Como fechar um Redis aberto, criar um usuário para cada aplicação com ACLs e ligar o TLS.
---
## Objective

Iniciei a imagem oficial do Redis sem mudar nada e gravei nela **de outro container, sem senha**. Esta lição fecha essa porta, cria um usuário para cada aplicação e liga a criptografia.

## Use Cases

- Verificar se o seu Redis está aberto para a rede.
- Impedir que uma aplicação apague os dados de outra.
- Criptografar a conexão entre servidores.

## Deep Dive

Rodei tudo com Redis 8.12.

### O seu está aberto?

O Redis tem um `protected-mode`, que recusa conexões de fora quando não há senha. Na imagem oficial do Docker, ele vem **desligado**:

```text
CONFIG GET protected-mode
ACL LIST
```

Se a segunda resposta tem `user default on nopass ~* &* +@all`, quem alcança a porta pode fazer tudo, inclusive ler e apagar. Na internet, robôs procuram servidores Redis abertos o tempo todo.

Feche nesta ordem:

1. **Não publique a porta.** `-p 6379:6379` a abre em todos os endereços da máquina. Para uso local, `-p 127.0.0.1:6379:6379`. Entre containers, uma rede do Docker basta, sem `-p`.
2. Coloque uma senha no usuário padrão, ou desligue-o.
3. Crie um usuário para cada aplicação.

### Um usuário para cada aplicação

```text
ACL SETUSER shop on >a-long-password ~shop:* +@read +@write -@dangerous
ACL DRYRUN shop GET other:1
ACL LOG 10
```

Ele pode ler e escrever, só nas chaves `shop:*`, e sem os comandos perigosos. Testei:

| Comando | Resposta |
|---|---|
| `SET shop:1 a` | OK |
| `SET other:1 a` | `NOPERM No permissions to access a key` |
| `FLUSHALL` | `NOPERM ... no permissions to run the 'flushall' command` |
| `KEYS *` | `NOPERM` |
| `CONFIG GET maxmemory` | `NOPERM` |

O `ACL DRYRUN` testa uma permissão sem executar. O `ACL LOG` mostra quem foi recusado, e é onde você descobre que uma aplicação precisa de mais um comando.

Para só ler algumas chaves, use `%R~shop:*` no lugar de `~shop:*`.

### Não perca os usuários

Um usuário criado por comando some quando o Redis reinicia. Guarde-os em um arquivo e coloque no `redis.conf`:

```ini
aclfile /etc/redis/users.acl
```

Depois de uma mudança, o `ACL SAVE` grava, e o `ACL LOAD` lê de novo. O arquivo guarda um hash da senha, e não o texto. Mesmo assim, use senhas longas e aleatórias: o Redis também é rápido para quem tenta adivinhar.

### Criptografia

Sem TLS, a senha e os dados viajam em texto puro.

```ini
port 0
tls-port 6379
tls-cert-file /etc/redis/redis.crt
tls-key-file /etc/redis/redis.key
tls-ca-cert-file /etc/redis/ca.crt
```

O `port 0` desliga a porta sem criptografia. Por padrão, o cliente também precisa apresentar um certificado; `tls-auth-clients no` tira essa exigência, e sobra só a senha.

As réplicas e o cluster têm as próprias configurações, `tls-replication yes` e `tls-cluster yes`. Sem elas, esse tráfego continua aberto.

## Trade-offs

- **A rede vem primeiro.** Uma senha em uma porta aberta é só a segunda porta.
- **TLS tem um custo** de CPU a cada conexão nova. Com um pool de conexões, ele é pequeno.
- **O `rename-command` é o jeito antigo** de esconder comandos. Prefira as ACLs.

## Documentation Links

- [Maxwell Dayvson Da Silva et al., "Redis Essentials" (Packt, 2015), Chapter 7, "Security Techniques (Guard Your Data)," p. 131-140] - doc
- [Redis Documentation: ACL (rules, categories, selectors, external ACL files, Sentinel/replica user examples)](https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/) - doc
- [Redis Documentation: TLS (build flags, tls-port, certificate directives, mutual TLS, cluster/replication TLS)](https://redis.io/docs/latest/operate/oss_and_stack/management/security/encryption/) - doc
- [Redis Documentation: ACL SETUSER command](https://redis.io/commands/acl-setuser/) - doc
- [Redis Documentation: AUTH command (username/password form)](https://redis.io/commands/auth/) - doc
- [Redis Documentation: ACL CAT command](https://redis.io/commands/acl-cat/) - doc

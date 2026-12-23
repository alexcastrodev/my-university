---
version: 1.0
updatedAt: 2026-12-23
title: "Deploy de Rails com Kamal e Thruster"
summary: O papel do kamal-proxy, do Thruster e do Kamal, e a troca de versão medida sob carga: zero erros com o proxy, 712 conexões recusadas ao parar e subir. Também: por que o rollback não desfaz migrations.
---
## Objective

O Rails vem com o que precisa para ir para produção em uma máquina sua: um Dockerfile, o Thruster na frente
do Puma, e o Kamal para publicar. Este concept explica o papel de cada parte e mede a promessa mais
importante, que é trocar de versão sem perder requisições. O proxy e o Thruster foram testados em containers,
com kamal-proxy, Thruster 0.1.30 e Kamal 2.13.0. O `kamal deploy` completo por SSH não fez parte do teste.

## Use Cases

- Colocar uma aplicação em uma máquina virtual sem Kubernetes.
- Entender o que acontece entre o `kamal deploy` e a versão nova no ar.
- Descobrir por que um deploy para com "target failed to become healthy".
- Preparar uma migration que não quebra a versão antiga.

## Deep Dive

### Quem faz o quê

```
browser > kamal-proxy > Thruster > Puma > Rails
          (host)        (inside the application container)
```

- **kamal-proxy**: um por máquina. Recebe as portas 80 e 443, cuida do certificado e escolhe o container.
- **Thruster**: comprime, guarda cache de respostas públicas e entrega arquivos.
- **Kamal**: roda no seu computador ou no CI. Conecta por SSH e comanda o Docker. Nada dele fica rodando no
  servidor.

### A configuração

```yaml
# config/deploy.yml
service: shop
image: ana/shop
servers:
  web:
    - 192.0.2.10
  job:
    hosts:
      - 192.0.2.11
    cmd: bin/jobs
proxy:
  ssl: true
  host: shop.example.com
registry:
  username: ana
  password:
    - KAMAL_REGISTRY_PASSWORD
env:
  clear:
    WEB_CONCURRENCY: 2
  secret:
    - RAILS_MASTER_KEY
volumes:
  - shop_storage:/rails/storage
asset_path: /rails/public/assets
builder:
  arch: amd64
```

O `kamal config` valida esse arquivo sem tocar em servidor nenhum. Os nomes de segredos listados ali são
procurados em `.kamal/secrets`, que deve ler de um gerenciador de senhas ou do ambiente, e nunca conter os
valores:

```bash
# .kamal/secrets
KAMAL_REGISTRY_PASSWORD=$KAMAL_REGISTRY_PASSWORD
RAILS_MASTER_KEY=$(cat config/master.key)
```

O `kamal setup` prepara uma máquina nova, instalando o Docker. Depois disso, o `kamal deploy` monta a imagem,
envia para o registry, sobe o container novo ao lado do antigo e pede para o proxy trocar.

### A troca, medida

O teste tinha 8 clientes pedindo sem parar, enquanto a versão mudava. A versão nova levava 3 segundos para
subir.

| Método | Respostas da v1 | Respostas da v2 | Erros |
| --- | --- | --- | --- |
| kamal-proxy | 376 | 384 | 0 |
| Parar a antiga, subir a nova | 128 | 184 | 712 conexões recusadas |

O proxy consulta `/up` uma vez por segundo. Enquanto o container novo não responde 200, o antigo continua
servindo. Depois as requisições novas vão para o novo, e o antigo tem até 30 segundos para terminar o que
começou.

E se a versão nova estiver quebrada? No teste, o `/up` respondia sempre 500:

```
Error: target failed to become healthy within configured timeout (5s)
```

O comando falhou, e as 504 requisições feitas nesse tempo foram todas respondidas pela versão anterior. É por
isso que o `/up` importa. O do Rails diz que a aplicação **subiu**. Não coloque uma API externa ali: um problema
em outra empresa impediria você de publicar, até mesmo uma correção.

### Thruster, em números

Um arquivo CSS de 20.000 bytes, marcado como público:

| Requisição | `X-Cache` | Bytes enviados |
| --- | --- | --- |
| Primeira, sem compressão | miss | 20.000 |
| Com `Accept-Encoding: gzip` | hit | 100 |

(O arquivo era repetitivo, então a compressão foi muito melhor do que o normal.) Uma resposta com
`Cache-Control: private` não foi guardada: duas requisições, dois `miss`. O cache respeita o cabeçalho, então um
`public` errado em uma página com dados de usuário é um vazamento.

### Duas versões ao mesmo tempo

Durante a troca, a versão antiga e a nova usam **o mesmo banco**. Por padrão, o entrypoint do Dockerfile roda
`db:prepare` quando o servidor sobe, antes da troca. Então o código antigo roda por alguns segundos com o schema
novo.

Uma migration que remove ou renomeia uma coluna quebra a versão antiga. Faça em dois deploys: primeiro o código
para de usar a coluna, depois a migration a remove.

O mesmo vale para os assets. A página já aberta pede `application-abc123.css`, que só existe na versão antiga. O
`asset_path` mantém os dois conjuntos disponíveis durante a troca.

### Quando algo dá errado

```bash
kamal app logs                          # logs of all the machines
kamal app exec -i "bin/rails console"   # console in production
kamal rollback <version>                # goes back to a container kept on the server
kamal audit                             # who published what
```

O rollback é rápido porque os containers anteriores ficam na máquina, 5 por padrão. Ele troca o código e **não
desfaz migrations**, o que é mais um motivo para fazê-las em etapas.

## Trade-offs

- **A máquina é sua, com tudo.** Atualizações do sistema, firewall, backups e espaço em disco agora são trabalho
  seu. Uma plataforma gerenciada cobra exatamente por isso.
- **O banco como accessory não tem rede de proteção.** O Kamal sobe um container de PostgreSQL, mas não faz
  backup nem failover. Para dados que importam, considere um serviço gerenciado, e teste uma restauração.
- **O certificado automático precisa de um servidor.** Com `ssl: true`, o Let's Encrypt funciona quando a
  aplicação é publicada em um servidor web. Com vários, coloque um balanceador na frente, e ele cuida do TLS.
- **Ele não decide de quantas máquinas você precisa.** Não há escala automática nem mudança dos containers de uma
  máquina que morreu. Quando isso vira uma necessidade frequente, o Kubernetes começa a compensar a complexidade.

## Documentation Links

- [Kamal, configuration overview](https://kamal-deploy.org/docs/configuration/overview/) (doc)
- [Kamal, proxy](https://kamal-deploy.org/docs/configuration/proxy/) (doc)
- [Kamal, rollback](https://kamal-deploy.org/docs/commands/rollback/) (doc)
- [kamal-proxy, README](https://github.com/basecamp/kamal-proxy) (doc)
- [Thruster, README](https://github.com/basecamp/thruster) (doc)

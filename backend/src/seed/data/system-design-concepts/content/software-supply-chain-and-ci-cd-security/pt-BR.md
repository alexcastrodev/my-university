---
version: 1.0
updatedAt: 2026-12-23
title: "Segurança da cadeia de suprimentos e do CI/CD"
description: "O que cada verificação de segurança de uma pipeline encontra e o que ela não vê: varredura de segredos, de dependências e de imagens, SBOM, actions fixadas, scripts de instalação, assinatura e proveniência. Cada verificação foi executada em um exemplo pequeno, e a lição mostra a saída."
difficulty: Intermediate
readingTime: 14
tags:
  - Segurança
  - CI/CD
  - Cadeia de Suprimentos
  - Confiabilidade
prerequisites: []
related:
  - label: "Authentication and Authorization at Scale"
    slug: authentication-and-authorization-at-scale
  - label: "Progressive Delivery: Canary, Blue-Green, and Feature Flags"
    slug: progressive-delivery-canary-blue-green-and-feature-flags
---

## Visão Geral

A maior parte do código que você publica não foi escrita por você, e todo ele passa por uma máquina que guarda as suas credenciais. O primeiro fato é o problema da **cadeia de suprimentos de software**: uma dependência, uma imagem base ou uma action pode ser a porta de entrada do atacante. O segundo faz da pipeline de CI/CD um alvo tão valioso quanto a produção.

Em 1984, Ken Thompson descreveu um compilador que inseria uma porta dos fundos nos programas que compilava, e nas novas cópias de si mesmo, sem nada visível no código-fonte. A conclusão dele foi que não dá para confiar totalmente em código que você não criou. Em 2020, Ohm e colegas estudaram 174 pacotes maliciosos publicados no npm, PyPI, RubyGems e Maven Central. Em média, um pacote ficou disponível por 209 dias antes de ser denunciado.

Uma pipeline não elimina a necessidade de confiar. Ela pode tornar a confiança explícita, limitada e verificável. Esta lição percorre as verificações na ordem em que o código passa por elas, e diz o que cada uma **não** vê.

## O Caminho do Commit até a Produção

```mermaid
flowchart LR
    A[Commit] --> B[Dependências]
    B --> C[Build]
    C --> D[Imagem]
    D --> E[Deploy]
    A -.- A1[Varredura de segredos, SAST]
    B -.- B1[Lockfile, SCA, scripts de instalação]
    C -.- C1[Actions fixadas, privilégio mínimo]
    D -.- D1[Varredura da imagem, SBOM, assinatura]
    E -.- E1[Verificar pelo digest]
```

| Verificação | Pergunta que responde | O que não vê |
|---|---|---|
| Varredura de segredos | Uma credencial entrou no repositório? | Segredos sem formato conhecido |
| SAST | Nosso código tem um padrão perigoso? | Lógica de negócio, regra de autorização errada |
| SCA (dependências) | Usamos uma versão com falha publicada? | Um pacote malicioso que ninguém denunciou ainda |
| Varredura da imagem | O sistema base tem falha publicada? | O mesmo, e o que foi copiado à mão |
| SBOM | O que há dentro desta versão? | Se aquilo é seguro |
| Assinatura e proveniência | Quem construiu isto, e de qual commit? | Se o commit é bom |

## Segredos: Apagar Não É Remover

Um token foi commitado no `.env`. O commit seguinte apagou o arquivo e o colocou no `.gitignore`. A busca nos arquivos não acha nada. A busca no histórico acha:

```
arquivos com o segredo agora: 0
gitleaks git .
leaks found: 1
```

Quem tem um clone ainda tem o token. Reescrever o histórico não alcança os clones, forks e caches que já existem, então a ordem importa:

1. **Revogue** a credencial e emita outra.
2. Verifique o registro de acessos dela.
3. Só então limpe o histórico, se ainda valer a pena.

A correção melhor é não ter segredo de longa duração. Com OpenID Connect, a pipeline troca um token de identidade assinado por uma credencial que dura minutos, e não sobra nada para vazar das configurações do repositório.

## Dependências: Falhas Conhecidas e Pacotes Desconhecidos

Um scanner compara as versões do seu lockfile com uma base pública. Um `package.json` com duas bibliotecas antigas, `lodash` 4.17.15 e `minimist` 1.2.0, deu 8 falhas (1 crítica, 4 altas), as 8 com versão corrigida disponível. É o lockfile que faz isso funcionar: sem ele, a varredura e o build podem resolver versões diferentes.

A varredura só conhece o que já foi denunciado. Para um pacote malicioso desde o início, os 209 dias acima são a janela de exposição. O que ajuda nesse caso:

- **Confira o nome.** No estudo, 61% dos pacotes imitavam o nome de um que já existia (typosquatting).
- **Espere antes de atualizar.** Uma idade mínima de alguns dias deixa outras pessoas encontrarem o problema primeiro. Abra exceção para correções de segurança.
- **Bloqueie scripts de instalação.** 56% dos pacotes começavam o ataque na instalação, antes de qualquer código seu importá-los.

O último é fácil de testar. Um pacote com um `postinstall` que grava um arquivo:

| Comando | O script rodou? |
|---|---|
| `npm install` (npm 10.9) | **sim** |
| `npm install --ignore-scripts` | não |
| `pnpm add` (pnpm 11.3) | não, `ERR_PNPM_IGNORED_BUILDS` |

O pnpm pede que você aprove cada pacote que precisa de um script. Um script que roda no CI consegue ler todas as variáveis de ambiente daquele passo, então não coloque um token de deploy no passo que instala dependências.

## Actions: Uma Tag Pode Mudar de Lugar

Em março de 2025, a action `tj-actions/changed-files` foi comprometida. Os atacantes moveram tags de versões existentes para um commit malicioso, que imprimia os segredos das pipelines nos logs. Ela era usada por mais de 23.000 repositórios, e os que referenciavam uma tag receberam o código novo sem mudar uma linha.

O mecanismo pode ser reproduzido com quatro comandos do Git:

```
v1 antes:  dd86ac89   conteúdo: good
v1 depois: c3baa658   conteúdo: bad
pelo SHA dd86ac89     conteúdo: good
```

Por isso, referencie o SHA completo do commit, e deixe a versão em um comentário, para que o Dependabot ou o Renovate atualizem os dois:

```yaml
- uses: actions/checkout@<SHA de 40 caracteres> # v7.0.1
```

Vale também para imagens de contêiner: `node:26-alpine` é uma tag, `node@sha256:...` é conteúdo. Fixar tem um custo. Uma versão fixada não recebe correções sozinha, então sem um robô de atualização você troca um risco por outro.

## As Permissões da Própria Pipeline

```yaml
permissions: {}            # nada por padrão

jobs:
  test:
    permissions:
      contents: read
  publish:
    needs: test
    environment: production   # a aprovação e os segredos ficam aqui
    permissions:
      contents: read
      id-token: write         # identidade de curta duração, sem chave guardada
```

- **Separe os jobs pela confiança.** O que executa código de um pull request não pode conseguir publicar.
- **Cuidado com `pull_request_target`.** Ele roda com os segredos do repositório principal. Fazer checkout do código de um fork nele entrega esses segredos a um desconhecido.
- **Não cole texto do usuário em um script.** O título de um pull request é uma entrada. `run: echo "${{ github.event.pull_request.title }}"` executa o que estiver nele. Passe por `env:` e use `"$TITLE"`.
- **Runners próprios guardam estado.** Em um repositório público, um pull request pode deixar algo para o próximo job. Use runners descartáveis.

## Imagens: A Maioria das Falhas Vem com a Base

O mesmo scanner, no mesmo dia (2026-12-23), em duas imagens base sem nenhuma aplicação:

| Imagem | Falhas | Com correção disponível |
|---|---|---|
| `node:18.12-alpine` | 163 (1 crítica, 77 altas) | 161 |
| `node:26-alpine` | 41 (0 críticas, 26 altas) | 40 |

Ninguém do time escreveu nenhuma delas. A correção mais barata é reconstruir com frequência sobre uma base atual, inclusive quando o seu código não mudou. A segunda é uma imagem menor: um build em vários estágios, sem o compilador e o gerenciador de pacotes no estágio final.

Uma imagem que estava limpa no dia do build não continua limpa. Varra o que está **rodando**, de forma agendada, e não só o que está sendo construído.

Um bloqueio precisa de uma regra que as pessoas consigam cumprir. "Falhar em crítica ou alta **com correção disponível**" dá para seguir. "Falhar em qualquer falha" é desligado na segunda semana. Para uma exceção, registre o motivo e uma data de validade.

## SBOM: A Lista de Que Você Precisa no Pior Dia

Uma **lista de materiais de software** (SBOM) enumera todos os componentes de uma versão, em um formato padrão como CycloneDX ou SPDX:

```
trivy fs --format cyclonedx --output sbom.json .
CycloneDX 1.7: lodash@4.17.15, minimist@1.2.0
```

Ela não protege nada por si só. O valor aparece quando uma falha grave é anunciada e a pergunta é "quais dos nossos 80 serviços têm essa biblioteca?". Com os SBOMs guardados, é uma busca. Sem eles, é uma semana perguntando de time em time. Gere no build, e guarde junto com a versão.

## Assinatura e Proveniência: Quem Construiu Isto

Uma assinatura liga uma imagem a uma chave. Com o `cosign`, uma imagem assinada e uma que não foi:

```
cosign verify --key cosign.pub registry/app@sha256:e233f2...
  - The signatures were verified against the specified public key

cosign verify --key cosign.pub registry/app@sha256:e77b40...
Error: no signatures found
```

A **proveniência** diz mais: qual repositório, qual commit e qual workflow produziram o arquivo. Um exemplo real, com a versão publicada da própria CLI do GitHub:

```
gh attestation verify gh_2.95.0_linux_amd64.tar.gz -R cli/cli      código de saída 0
  workflow: cli/cli/.github/workflows/deployment.yml@refs/heads/trunk
  commit:   70bb306bd25eb407f90eabefd98824aed62cf519
  runner:   github-hosted

# o mesmo arquivo com um byte a mais
Error: no attestations found                                       código de saída 1
```

O framework SLSA organiza isso em níveis para o build:

| Nível | Exige | Protege contra |
|---|---|---|
| L1 | A proveniência existe | Enganos, falta de documentação |
| L2 | Assinada, em uma plataforma de build hospedada | Adulteração depois do build |
| L3 | Plataforma de build reforçada | Adulteração durante o build |

Dois avisos. Uma assinatura que ninguém verifica é enfeite: a verificação precisa estar no deploy, e precisa recusar. E a proveniência prova a origem, não a qualidade. Se o atacante conseguir colocar um commit na branch principal, o build o assina como qualquer outro, e por isso a revisão de código e a proteção da branch fazem parte desta cadeia.

## Trade-offs

- **Cada verificação custa tempo em cada pull request.** Rode ali as rápidas (segredos, dependências) e as lentas de forma agendada. Uma pipeline de 40 minutos é uma que as pessoas aprendem a contornar.
- **Falsos positivos gastam a confiança.** Uma falha em uma função que você nunca chama também é reportada. Priorize pela exposição e pela existência de correção, e não só pelo número da severidade.
- **Fixar ou estar atualizado.** Versões fixadas são previsíveis e envelhecem. Fixe **e** automatize a atualização, ou não faça nenhum dos dois.
- **Um período de espera atrasa também as correções boas.** A regra que evita uma versão maliciosa no primeiro dia também segura uma correção. Atualizações de segurança precisam de um caminho próprio e mais rápido.
- **O scanner também é uma dependência.** Ele roda na sua pipeline com acesso ao seu código. Fixe a versão, e não dê segredos a ele.
- **Por onde começar.** Lockfile, varredura de segredos, varredura de dependências, permissões mínimas e actions fixadas levam cerca de um dia e cobrem os casos mais comuns. SBOM, assinatura e proveniência vêm depois, quando alguém for consultá-los ou verificá-los.

## Perguntas de Entrevista

- Uma pessoa do time commitou uma chave e a apagou no commit seguinte. O que você faz, e em que ordem?
- Por que uma varredura de dependências não detecta um pacote malicioso publicado ontem? O que reduz esse risco?
- Qual é a diferença entre referenciar uma action pela tag e pelo SHA? O que você perde com o SHA?
- O que uma assinatura válida em uma imagem prova, e o que ela não prova?
- Como você descobriria, em dez minutos, quais serviços usam uma biblioteca com uma falha anunciada hoje?
- Por que é perigoso fazer checkout do código de um fork em um workflow `pull_request_target`?

## Referências

- [Reflections on Trusting Trust (Ken Thompson, Communications of the ACM, 1984)](https://doi.org/10.1145/358198.358210)
- [Backstabber's Knife Collection: A Review of Open Source Software Supply Chain Attacks (Ohm, Plate, Sykosch e Meier, DIMVA 2020)](https://arxiv.org/abs/2005.09535)
- [SLSA v1.2: Build Track](https://slsa.dev/spec/v1.2/build-track-basics)
- [GitHub Docs: Secure use reference for GitHub Actions](https://docs.github.com/en/actions/reference/security/secure-use)
- [GitHub Docs: Artifact attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations)
- [CVE-2025-30066: tj-actions/changed-files](https://github.com/advisories/GHSA-mrrh-fwg8-r2c3)
- [OWASP Top 10 CI/CD Security Risks](https://owasp.org/www-project-top-10-ci-cd-security-risks/)
- [Sigstore: Signing with Cosign](https://docs.sigstore.dev/cosign/signing/overview/)

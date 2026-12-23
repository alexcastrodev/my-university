---
version: 1.0
updatedAt: 2026-12-23
title: "Segurança de dependências no Maven e no Gradle"
summary: "O caminho completo com uma dependência vulnerável de verdade: descobrir o Log4Shell em uma transitiva que não está no pom.xml, gerar o SBOM, varrer, corrigir com um BOM e verificar a integridade. Com o teste em que um jar adulterado passa no Maven padrão com BUILD SUCCESS."
---
## Objective

Você declara uma dependência, e o build traz dezenas. Cada uma é código que roda com as permissões da sua aplicação, e a maioria você não escolheu. A segurança de dependências responde a três perguntas: **o que tem dentro**, **alguma parte tem uma falha conhecida**, e **o arquivo que baixei é o que deveria ser**.

Nem todo alerta tem a mesma urgência. Pashchenko e colegas estudaram as 200 bibliotecas Java de código aberto mais populares usadas pela SAP. Cerca de 20% das dependências vulneráveis nem eram implantadas, e 81% podiam ser corrigidas com uma simples atualização. O trabalho está em separar e atualizar, e não em entrar em pânico.

Este concept faz o caminho inteiro com o Maven 3.10 e o Gradle 9.9, usando uma dependência vulnerável de verdade.

## Use Cases

- **Descobrir se uma vulnerabilidade nova afeta você**, em minutos.
- **Corrigir uma dependência transitiva** que você não declarou.
- **Detectar um jar adulterado** antes que ele rode.
- **Entregar uma lista de componentes** (SBOM) a um cliente ou auditor.

## Deep Dive

### O que tem dentro

Um projeto declara só `spring-boot-starter-log4j2`, versão 2.6.1:

```bash
mvn dependency:tree
```

```
\- org.springframework.boot:spring-boot-starter-log4j2:jar:2.6.1
   +- org.apache.logging.log4j:log4j-slf4j-impl:jar:2.14.1
   +- org.apache.logging.log4j:log4j-core:jar:2.14.1
```

O `log4j-core` 2.14.1 é a versão do Log4Shell, e ele não aparece no `pom.xml`. No Gradle, o comando é `gradle dependencies`, e `dependencyInsight --dependency log4j-core` mostra quem o trouxe.

### A lista como arquivo: SBOM

```bash
mvn org.cyclonedx:cyclonedx-maven-plugin:makeAggregateBom   # target/bom.json
```

Guarde o SBOM de cada versão publicada. Quando vier o próximo Log4Shell, a pergunta "quais dos nossos sistemas têm isso?" é uma busca em arquivos, e não uma semana de reuniões.

### Há uma falha conhecida?

```bash
osv-scanner scan source -L target/bom.json
```

```
log4j-core 2.14.1   GHSA-jfh8-c2jp-5v3q   CVE-2021-44228   (Log4Shell)
log4j-core 2.14.1   GHSA-7rjr-3q55-vv33   CVE-2021-45046
...
```

Rode em todo pull request, e também **todo dia** na branch principal. O código não muda, mas a lista de falhas conhecidas muda.

### Corrigir o que você não declarou

Não adicione o `log4j-core` como dependência direta só para trocar a versão. Diga qual versão vale para a árvore inteira:

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>org.apache.logging.log4j</groupId>
            <artifactId>log4j-bom</artifactId>
            <version>2.25.5</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>
```

```
+- org.apache.logging.log4j:log4j-core:jar:2.25.5
```

O BOM mantém os módulos da mesma família na mesma versão. No Gradle, use `platform(...)` ou `constraints`. Quando a biblioteca que traz a dependência for atualizada, remova a sobrescrita: uma esquecida prende você a uma versão antiga.

### Este arquivo é o certo?

Um arquivo foi acrescentado ao jar do `log4j-core` no repositório local. O jar continuou válido:

| Maven | Resultado |
|---|---|
| padrão | **`BUILD SUCCESS`** |
| com checksums confiáveis | `BUILD FAILURE` |

Por padrão, o Maven compara o download com um checksum que vem do **mesmo servidor**, e não confere de novo o que já está no repositório local. Quem controla o servidor controla os dois. A defesa é guardar os checksums no seu repositório Git. Registre uma vez:

```bash
mvn compile \
  -Daether.artifactResolver.postProcessor.trustedChecksums=true \
  -Daether.artifactResolver.postProcessor.trustedChecksums.checksumAlgorithms=SHA-256 \
  -Daether.artifactResolver.postProcessor.trustedChecksums.record=true \
  -Daether.trustedChecksumsSource.summaryFile=true \
  -Daether.trustedChecksumsSource.summaryFile.basedir=$PWD/.mvn/checksums
```

E verifique sempre, com o `.mvn/maven.config`:

```
-Daether.artifactResolver.postProcessor.trustedChecksums=true
-Daether.artifactResolver.postProcessor.trustedChecksums.checksumAlgorithms=SHA-256
-Daether.artifactResolver.postProcessor.trustedChecksums.failIfMissing=true
-Daether.trustedChecksumsSource.summaryFile=true
-Daether.trustedChecksumsSource.summaryFile.basedir=${session.rootDirectory}/.mvn/checksums
```

Este projeto pequeno teve 102 entradas: os plugins também contam, e eles também executam código.

No Gradle, já vem pronto:

```bash
gradle --write-verification-metadata sha256 build    # gradle/verification-metadata.xml
```

Com um hash que não bate:

```
> Dependency verification failed for configuration ':compileClasspath'
  One artifact failed verification: log4j-core-2.26.1.jar
  This can indicate that a dependency has been compromised. Please carefully verify the checksums.
```

### Versões que não mudam sozinhas

`2.+` no Gradle, ou um intervalo no Maven, traz uma versão nova sem ninguém aprovar. Prefira versões exatas. Se precisar de intervalos no Gradle, trave o resultado:

```kotlin
dependencyLocking { lockAllConfigurations() }
```

```bash
gradle dependencies --write-locks    # gradle.lockfile
```

```
org.apache.logging.log4j:log4j-core:2.26.1=compileClasspath,runtimeClasspath,...
```

## Trade-offs

- **O primeiro checksum é um ato de confiança.** Ele registra o que foi baixado naquele dia. Protege contra mudanças posteriores, e não contra uma versão que já foi publicada com código malicioso.
- **A verificação custa manutenção.** Cada atualização muda o arquivo de checksums. Sem um robô que faça isso junto com a versão, as pessoas acabam desligando.
- **Atualizar rápido ou esperar um pouco.** Rápido fecha falhas conhecidas. Esperar alguns dias nas versões comuns dá tempo de um pacote comprometido ser descoberto. Faça os dois: correção imediata para segurança, e espera para o resto.
- **Um alerta não é uma exploração.** Veja primeiro se a dependência vai para produção, e depois se o código vulnerável é alcançado. Se decidir ignorar, escreva o motivo e uma data de revisão.
- **A melhor dependência é a que você não tem.** `mvn dependency:analyze` lista as declaradas e não usadas. Antes de adicionar uma por causa de uma função, veja se o JDK já tem.

## Documentation Links

- [Vulnerable Open Source Dependencies: Counting Those That Matter (Pashchenko et al., ESEM 2018)](https://arxiv.org/abs/1808.09753) - paper
- [Maven: Introduction to the Dependency Mechanism](https://maven.apache.org/guides/introduction/introduction-to-dependency-mechanism.html) - doc
- [Maven Resolver: Expected Checksums](https://maven.apache.org/resolver/expected-checksums.html) - doc
- [Gradle: Verifying Dependencies](https://docs.gradle.org/current/userguide/dependency_verification.html) - doc
- [CycloneDX](https://cyclonedx.org/) - doc
- [OSV-Scanner](https://google.github.io/osv-scanner/) - doc

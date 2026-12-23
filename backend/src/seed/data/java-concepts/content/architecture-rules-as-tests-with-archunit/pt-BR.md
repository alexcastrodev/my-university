---
version: 1.0
updatedAt: 2026-12-23
title: "Regras de arquitetura como teste com ArchUnit"
summary: "Uma regra na wiki que ninguém confere é um desejo. Como transformar em teste, achar ciclos entre pacotes, e ligar em um sistema com 300 violações sem parar ninguém."
---
## Objective

"O domínio não depende do banco" está escrito na wiki. Seis meses depois, há onze imports que dizem o contrário. Ninguém decidiu isso: cada um era pequeno, e passou em uma revisão de sexta-feira.

Uma regra que ninguém confere é um desejo. O **ArchUnit** lê as classes compiladas e transforma a regra em um teste JUnit, que falha no build com a linha da violação.

Este conceito escreve quatro regras, mostra o que cada uma achou, e como adotar isso em um sistema que já tem centenas de violações.

## Use Cases

- **Camadas ou hexágonos**: quem pode depender de quem.
- **Nenhum ciclo** entre pacotes.
- **Proibir uma chamada**: `Instant.now()` no domínio, `System.out`, uma biblioteca antiga.
- **Uma migração em andamento**: o pacote antigo só pode encolher.

## Deep Dive

### As regras

```java
@AnalyzeClasses(packages = "shop", importOptions = ImportOption.DoNotIncludeTests.class)
class ArchitectureTest {

    @ArchTest
    static final ArchRule domain_is_independent =
            noClasses().that().resideInAPackage("..domain..")
                    .should().dependOnClassesThat().resideInAnyPackage("..infra..", "..web..")
                    .because("as regras de negócio não podem conhecer o banco (ADR 7)");

    @ArchTest
    static final ArchRule no_cycles = slices().matching("shop.(*)..").should().beFreeOfCycles();

    @ArchTest
    static final ArchRule clock_is_injected =
            noClasses().that().resideInAPackage("..domain..").should().callMethod(Instant.class, "now");
}
```

A dependência é `com.tngtech.archunit:archunit-junit5`, só para testes. Em um projeto com três pacotes, a mensagem diz exatamente onde:

```text
Rule 'no classes that reside in a package '..domain..' should depend on classes that reside
in any package ['..infra..', '..web..'], because as regras de negócio não podem conhecer o banco (ADR 7)' was violated (1 times):
Field <shop.domain.Order.table> has type <shop.infra.OrderTable> in (Order.java:0)
```

Escreva o `because`. Quem vai ver essa falha provavelmente é alguém que entrou no mês passado, e o motivo é o que ensina. Apontar para o registro da decisão é melhor ainda: veja `architecture-decision-records-and-conways-law`.

### Ciclos

A segunda regra achou algo que ninguém veria lendo um arquivo:

```text
Cycle detected: Slice domain -> Slice infra -> Slice domain
  1. Field <shop.domain.Order.table> has type <shop.infra.OrderTable>
  2. Method <shop.infra.OrderTable.load()> has return type <shop.domain.Order>
```

Dois pacotes que dependem um do outro são, na prática, um só: não dá para entender, testar ou mover um sem o outro. Esta é a regra mais valiosa para ligar primeiro, porque não depende de qual arquitetura você escolheu.

### Uma regra com erro de digitação

Escrevi `"..domian.."` de propósito. Uma regra sobre um pacote que não existe não tem violação, então deveria passar para sempre, em silêncio. O ArchUnit **falha**:

```text
Rule '...' failed to check any classes.
```

Isso protege também contra o dia em que alguém renomeia o pacote. Se for mesmo esperado que esteja vazio, diga com `allowEmptyShould(true)`.

### Em código antigo: congele

Ligar a regra em um sistema com 300 violações dá um build vermelho e uma regra desligada no mesmo dia. O `freeze` registra as de hoje e só reclama das novas:

```java
@ArchTest
static final ArchRule frozen = freeze(domain_is_independent);
```

```properties
# src/test/resources/archunit.properties
freeze.store.default.path=arch-store
freeze.store.default.allowStoreCreation=true
```

Na primeira execução, com uma violação, o teste passou e criou um arquivo com ela. Acrescentei uma classe `Refund` que também usa o banco, e o teste falhou, mostrando **só** a nova:

```text
Field <shop.domain.Refund.t> has type <shop.infra.OrderTable> in (Refund.java:0)
```

O arquivo vai para o git. Quando alguém corrige uma antiga, ela sai da lista sozinha, e não pode voltar. No CI, use `allowStoreCreation=false`: sem o arquivo, ele criaria um novo e aceitaria tudo.

### O que ele não vê

Ele lê bytecode, então o que não está lá escapa:

- **Reflexão.** `Class.forName("shop.infra.OrderTable")` passou. O mesmo vale para um nome em um arquivo de configuração.
- **Constantes.** O compilador copia o valor de um `static final int` para quem usa, e a dependência some.
- **O banco.** Dois módulos que gravam na mesma tabela estão acoplados, e nenhum `import` mostra isso.

### Outras formas de fechar a porta

| | Quando avisa | O que fecha |
|---|---|---|
| classe package-private | ao compilar | o pacote |
| módulo Maven ou Gradle | ao compilar | a dependência entre módulos |
| JPMS (`module-info`) | ao compilar e ao rodar | pacotes não exportados |
| Spring Modulith | no teste | módulos de uma aplicação Spring |
| ArchUnit | no teste | qualquer regra que você consiga escrever |

Quanto mais cedo, melhor. Se uma classe pode ser package-private, não escreva uma regra: tire o `public`. O ArchUnit é para o que o compilador não sabe dizer.

## Trade-offs

- **Poucas regras, e importantes.** Cinco que todos respeitam valem mais que quarenta que geram exceções.
- **Não é para estilo.** Nomes e formatação têm ferramentas mais baratas.
- **Ele protege uma decisão, não toma uma.** Proibir uma dependência ruim não torna o desenho bom.
- **Uma exceção na regra é informação.** Se apareceu a terceira, talvez a regra esteja errada. Mude, e registre por quê.
- **Custa quase nada em tempo.** As seis regras do exemplo rodaram em 0,6 s, e as classes são lidas uma vez por classe de teste. Em um sistema com milhares de classes, leva alguns segundos.

## Documentation Links

- [ArchUnit: User Guide](https://www.archunit.org/userguide/html/000_Index.html) - doc
- [ArchUnit on GitHub](https://github.com/TNG/ArchUnit) - doc

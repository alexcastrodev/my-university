---
version: 1.0
updatedAt: 2026-12-23
title: "Ocultação de informação e fronteiras entre módulos"
summary: "O critério de Parnas, de 1972: dividir um sistema pelas decisões que podem mudar, e não pelos passos do processamento. Como reconhecer o que vazou e fazer o compilador proteger a fronteira."
---
## Objective

Escolher onde dividir um sistema. Em 1972, David Parnas mostrou que a divisão natural, pelos **passos** do processamento, é a pior para mudar o sistema depois. A melhor é pelas **decisões que podem mudar**: cada módulo esconde uma delas dos outros.

## Use Cases

- Uma mudança pequena, como um novo formato de arquivo, mexe em dez classes.
- Decidir o que fica junto em um pacote, um módulo Maven ou um serviço.
- Revisar uma interface que mostra demais o que há por dentro.

## Deep Dive

### O exemplo do paper

Um programa recebe linhas de texto e imprime um índice com todas as rotações circulares, em ordem alfabética. Duas formas de dividi-lo:

| Divisão | Módulos |
|---|---|
| por passos | ler, girar, ordenar, imprimir |
| por decisões | como as linhas são guardadas, como as rotações são obtidas, quando a ordenação é feita |

Na primeira, os quatro módulos conhecem a estrutura dos dados na memória. Se ela muda, todos mudam. Na segunda, só um módulo conhece.

### Em Java

O que o resto do programa precisa saber sobre as linhas cabe em três métodos:

```java
interface Lines {
    int count();
    int words(int line);
    String word(int line, int i);
}

static List<String> index(Lines lines) { ... }   // só usa a interface
```

Uma implementação guarda uma lista de arrays. Outra guarda um só `char[]` com as posições. O método `index` não mudou uma linha, e o resultado das duas é o mesmo. A decisão "como guardar" está escondida.

Se a interface fosse `List<String[]> lines()`, a decisão escondida ficaria exposta, e nenhum chamador sobreviveria à mudança.

### A pergunta a fazer

Para cada módulo: **qual decisão ele esconde?** Se a resposta é um assunto do negócio ou uma tecnologia ("como calculamos o frete", "qual fornecedor envia o SMS"), está bom. Se é um passo ("o módulo que processa"), desconfie.

Decisões comuns que merecem ser escondidas:

- o formato de um arquivo ou de uma API externa;
- o banco e as suas tabelas;
- uma regra de cálculo que o negócio muda;
- a escolha de uma biblioteca;
- a ordem em que as coisas são feitas.

### Sinais de que algo vazou

```java
// o chamador sabe que é uma tabela, o nome da coluna e o código do status
List<Map<String, Object>> rows = customers.query("status = 2");

// o chamador sabe só o que quer
List<Customer> active = customers.active();
```

- O nome de uma tecnologia aparece no nome de um método: `getFromRedis`.
- Um tipo de uma biblioteca aparece na assinatura: `HttpResponse`, `ResultSet`.
- Duas classes sempre mudam no mesmo commit. O seu histórico do Git mostra isso melhor que qualquer diagrama.

### Fazendo o compilador proteger

Uma regra que depende da memória não dura. Da mais leve à mais pesada:

1. **Pacote**: deixe a classe sem `public`. É de graça, e quase ninguém usa.
2. **Teste de arquitetura**: o ArchUnit derruba o build quando aparece uma dependência proibida (veja `hexagonal-architecture-ports-and-adapters`).
3. **Módulo Java**: `exports` só do pacote da interface (veja `java-platform-module-system`).
4. **Módulo de build**: um projeto Maven ou Gradle separado.

Um serviço separado não está nesta lista. Ele acrescenta rede, deploy e falha parcial, e não corrige uma divisão ruim: dois serviços que mudam juntos são piores que duas classes que mudam juntas.

### Módulos profundos

John Ousterhout dá uma medida complementar: um bom módulo oferece muito atrás de uma interface **pequena**. Os arquivos do sistema operacional são o exemplo clássico: cinco operações escondem discos, cache e permissões. O oposto é a classe que só repassa a chamada:

```java
class OrderService { Order find(String id) { return repository.find(id); } }
```

Ela tem o custo de uma camada e não esconde nada.

## Trade-offs

- **Você precisa adivinhar o que vai mudar**, e às vezes vai errar. Esconda o que já mudou uma vez, ou que depende de terceiros. O resto pode esperar.
- **Cada fronteira é código para ler.** Uma interface com uma só implementação que não esconde nada é só mais um arquivo.
- **Pode custar desempenho.** O próprio paper avisa: muitas chamadas pequenas entre módulos podem ser lentas. Em Java o compilador remove quase todo esse custo. Entre serviços, não.
- **Duplicar pode ser melhor que compartilhar.** Dois módulos que usam a mesma classe por motivos diferentes ficam presos um ao outro.

## Documentation Links

- [David Parnas, "On the Criteria To Be Used in Decomposing Systems into Modules", Communications of the ACM, 1972](https://doi.org/10.1145/361598.361623) - paper
- [ArchUnit User Guide](https://www.archunit.org/userguide/html/000_Index.html) - doc

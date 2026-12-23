---
version: 1.0
updatedAt: 2026-12-23
title: "Modelagem de ameaças com STRIDE"
description: "Achar falhas de segurança no desenho, antes de existir código. As quatro perguntas, o diagrama com as fronteiras de confiança, e o STRIDE aplicado a uma redefinição de senha, em que um único cabeçalho fez o link do e-mail apontar para o domínio do atacante."
difficulty: Intermediate
readingTime: 11
tags:
  - Segurança
  - Arquitetura
  - Processo
prerequisites: []
related:
  - label: "Authentication and Authorization at Scale"
    slug: authentication-and-authorization-at-scale
  - label: "Software Supply Chain and CI/CD Security"
    slug: software-supply-chain-and-ci-cd-security
  - label: "Rate Limiting"
    slug: rate-limiting
---

## Visão Geral

Um scanner acha uma biblioteca vulnerável e uma consulta mal escrita. Ele não acha o endpoint de exportação que ninguém protegeu, nem a redefinição de senha que confia no dado errado, porque nesses casos o código faz exatamente o que foi pedido. O erro está no **desenho**.

**Modelagem de ameaças** é procurar essas falhas no desenho, quando corrigir ainda é apagar uma linha. Adam Shostack resume em quatro perguntas, e o Threat Modeling Manifesto as adotou:

1. **No que estamos trabalhando?** Um diagrama.
2. **O que pode dar errado?** Uma lista de ameaças. É aqui que entra o STRIDE.
3. **O que vamos fazer a respeito?** Uma decisão para cada uma.
4. **Fizemos um trabalho bom o bastante?** Uma conferência de que foi feito mesmo.

Não exige um especialista em segurança. Exige as pessoas que conhecem o sistema, uma hora, e um quadro branco.

## 1. O Diagrama

O exemplo é o "esqueci minha senha" de qualquer sistema:

```mermaid
flowchart LR
    U["Pessoa<br/>(ou atacante)"]
    subgraph T["nossa rede"]
      A["API"]
      D[("Banco")]
      Q["Fila de e-mail"]
    end
    M["Provedor de e-mail"]
    U -->|"1. e-mail"| A
    A -->|"2. token"| D
    A -->|"3. link"| Q
    Q -->|"4. mensagem"| M
    M -.->|"5. link"| U
    U -->|"6. token + senha nova"| A
```

O que importa são as **fronteiras de confiança**: os pontos em que um dado passa de quem você não controla para quem você controla, ou o contrário. Aqui são duas: da pessoa para a API, e de nós para o provedor de e-mail. As ameaças se concentram nas setas que as atravessam.

Desenhe o que existe, não o que deveria existir. Se há um serviço antigo que também lê aquela tabela, ele entra no desenho.

## 2. STRIDE: O Que Pode Dar Errado

STRIDE é uma lista de seis tipos de ameaça, criada na Microsoft. Cada um é o contrário de uma propriedade que você quer:

| Letra | Ameaça | Propriedade violada | A pergunta |
|---|---|---|---|
| **S** | Spoofing (falsificar identidade) | Autenticação | Alguém consegue se passar por outra pessoa ou sistema? |
| **T** | Tampering (adulterar) | Integridade | Alguém consegue alterar os dados no caminho ou guardados? |
| **R** | Repudiation (negar) | Prova | Alguém consegue fazer e negar, sem conseguirmos mostrar? |
| **I** | Information disclosure (vazar) | Confidencialidade | Alguém consegue ver o que não deveria? |
| **D** | Denial of service (derrubar) | Disponibilidade | Alguém consegue parar, ou deixar caro? |
| **E** | Elevation of privilege (ganhar poder) | Autorização | Alguém consegue fazer mais do que pode? |

Percorra as setas que atravessam uma fronteira e faça as seis perguntas para cada uma. Na redefinição de senha:

| | Ameaça |
|---|---|
| **S** | O link do e-mail é montado com o cabeçalho `Host`, que o atacante escolhe |
| **T** | A última requisição leva o token **e** o e-mail, e o servidor usa o e-mail |
| **R** | A senha foi trocada, e não há registro de quando, de onde, nem com qual token |
| **I** | "E-mail não encontrado" conta quem é cliente |
| **D** | Mil pedidos para a mesma pessoa: a caixa dela cheia, e a conta de e-mail |
| **E** | Um atendente comum consegue iniciar a redefinição de um administrador |

### A primeira, de verdade

Parece rebuscada, então vale ver. O código comum em Spring para montar o link:

```java
ServletUriComponentsBuilder.fromCurrentContextPath().path("/reset/{t}").buildAndExpand(token)
```

E três requisições à mesma aplicação (Spring Boot 4.2):

| Requisição | Link que vai no e-mail |
|---|---|
| normal | `http://localhost:8080/reset/TOKEN` |
| `Host: evil.example` | `http://evil.example/reset/TOKEN` |
| `X-Forwarded-Host: evil.example`, com `server.forward-headers-strategy=framework` | `http://evil.example/reset/TOKEN` |

O atacante pede para redefinir a **sua** senha, enviando esse cabeçalho. Você recebe um e-mail legítimo, da empresa verdadeira, e clica. O token vai para o atacante.

Nenhum scanner reclama: a função faz o que a documentação diz. A pergunta "quem escolhe este valor?" encontra isso em um minuto.

## 3. O Que Fazer com Cada Uma

Há quatro respostas possíveis, e todas são válidas **se ficarem escritas**:

- **Reduzir:** colocar um controle.
- **Eliminar:** remover a parte que cria a ameaça.
- **Transferir:** deixar com quem faz melhor, como um provedor de identidade.
- **Aceitar:** alguém com autoridade para isso assina, com o motivo.

| Ameaça | Decisão |
|---|---|
| S: `Host` | **Eliminar:** o endereço vem da configuração, nunca da requisição |
| T: e-mail na requisição | **Eliminar:** o token sozinho diz quem é a pessoa |
| R: sem registro | Reduzir: evento de auditoria, e um aviso à pessoa por e-mail |
| I: "não encontrado" | Reduzir: sempre a mesma resposta, e o envio em segundo plano, para o tempo também ser o mesmo |
| D: mil pedidos | Reduzir: limite por conta e por IP (veja Rate Limiting) |
| E: administrador | Reduzir: administradores só redefinem com um segundo fator |

Repare que as duas melhores correções **tiraram** alguma coisa. No desenho isso é barato. Em produção, "parar de aceitar o e-mail na requisição" é uma mudança de contrato.

Para escolher a ordem, "quão fácil é" e "quão ruim seria", cada um com alto, médio ou baixo, bastam. Fórmulas com casas decimais dão uma impressão de precisão que ninguém tem.

## 4. Deu Certo?

Uma decisão que não vira tarefa foi só uma conversa. Cada ameaça a reduzir vira um **ticket** e, sempre que possível, um **teste**:

```java
@Test
void resetLinkIgnoresTheHostHeader() {
    requestReset("ana@example.com", header("Host", "evil.example"));
    assertThat(lastEmail().body()).contains("https://app.example.com/reset/");
}
```

Guarde o diagrama e a tabela no repositório, ao lado do código. Volte a eles quando aparecer ou mudar uma seta que atravessa uma fronteira: uma integração nova, um novo tipo de usuário, um novo dado sensível. Não precisa ser em data marcada.

## Como Fazer a Primeira Sessão

1. **Escolha algo pequeno**, que está para ser construído. "O sistema inteiro" não termina.
2. **Chame de 3 a 5 pessoas**, incluindo alguém de operação ou do suporte. Elas sabem como ele é usado de verdade.
3. **15 minutos** desenhando, **30** fazendo as perguntas, **15** decidindo.
4. Durante as perguntas, **não discuta soluções.** Anote e siga, ou a hora acaba na primeira ameaça.
5. Saia com no máximo cinco tarefas, com dono.

Erros comuns: começar pela lista de ferramentas, desenhar 40 caixas, e só imaginar o gênio externo. Um ex-funcionário com a senha ainda válida e um cliente curioso são mais prováveis.

## Trade-offs

- **O STRIDE é um lembrete, não uma prova.** Ele ajuda a não esquecer um tipo de ameaça. Não garante que você achou todas.
- **Ele não cobre bem a privacidade.** Coletar mais dados que o necessário não aparece em nenhuma das seis letras. Para isso existe o LINDDUN, parecido e voltado à privacidade.
- **Por elemento ou por seta?** Fazer as seis perguntas para cada caixa gera uma lista longa e repetitiva. Começar pelas setas que atravessam uma fronteira acha mais cedo o que importa.
- **Não substitui** scanners, revisão nem teste de invasão. Cada um encontra o que os outros não veem.
- **O custo é o tempo das pessoas.** Para mudar um texto em uma tela, não compensa. Para login, pagamento, upload de arquivo ou uma integração nova, uma hora é barato.

## Perguntas de Entrevista

- O que é uma fronteira de confiança, e por que começar por ela?
- Aplique o STRIDE a um upload de arquivo. Qual ameaça você trataria primeiro?
- Por que um scanner não encontra o problema do cabeçalho `Host`?
- Quando aceitar um risco é a decisão correta, e quem deve tomá-la?
- Como você saberia que o modelo de ameaças de seis meses atrás ainda vale?

## Referências

- [Adam Shostack, "Threat Modeling: Designing for Security" (Wiley, 2014)](https://shostack.org/books/threat-modeling-book)
- [Threat Modeling Manifesto](https://www.threatmodelingmanifesto.org/)
- [OWASP: Threat Modeling Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Threat_Modeling_Cheat_Sheet.html)
- [Microsoft: STRIDE threat categories](https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool-threats)

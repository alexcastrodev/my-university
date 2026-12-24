---
version: 1.1
updatedAt: 2026-12-24
title: "Testes de Navegador com Selenium"
summary: Como testar em um navegador real sem falhas ao acaso: esperas, cliques que enganam e Page Objects, com cada caso medido no Chrome.
---
## Objective

O Selenium controla um navegador real: ele abre a página, digita, clica e lê. É o teste mais próximo do usuário, e também o mais lento e o que mais falha sem motivo. Esta lição mostra como evitar essas falhas, com cada caso medido no Chrome.

## Use Cases

- Testar o caminho mais importante: cadastrar, comprar, pagar.
- Corrigir testes que falham de vez em quando.
- Organizar os testes de várias páginas.

## Deep Dive

Rodei tudo com Selenium 4.55 e o Chrome sem janela.

### O teste e a página

```java
class SignUpPageTest {
  static WebDriver driver;

  @BeforeAll
  static void openBrowser() {
    driver = new ChromeDriver(new ChromeOptions().addArguments("--headless=new"));
  }

  @AfterAll
  static void closeBrowser() {
    driver.quit();
  }

  @Test
  void thanksAfterTheSignUp() {
    var page = new SignUpPage(driver).open();

    page.signUp("ana@example.com");

    assertEquals("Thank you", page.message());
  }
}
```

Os endereços dos elementos ficam em outra classe, chamada de **Page Object**. Quando a tela muda, você muda só ela:

```java
class SignUpPage {
  private static final By EMAIL = By.name("email");
  private static final By BUTTON = By.xpath("//button[text()='Sign up']");
  private static final By MESSAGE = By.cssSelector("[role=status]");

  private final WebDriver driver;

  SignUpPage(WebDriver driver) {
    this.driver = driver;
  }

  SignUpPage open() {
    driver.get(System.getProperty("app.url"));
    return this;
  }

  void signUp(String email) {
    driver.findElement(EMAIL).sendKeys(email);
    driver.findElement(BUTTON).click();
  }

  String message() {
    return new WebDriverWait(driver, Duration.ofSeconds(5))
        .until(visibilityOfElementLocated(MESSAGE))
        .getText();
  }
}
```

O Selenium baixa o driver certo sozinho. Você não precisa instalar o `chromedriver`.

### Espere pela coisa certa

Na minha página, a mensagem aparece 400 ms depois do clique:

| Forma | Resultado | Tempo |
|---|---|---|
| ler na hora | **falha**: `NoSuchElementException` | 5 ms |
| `Thread.sleep(3000)` | passa | 3.016 ms |
| `WebDriverWait` de 5 s | passa | **529 ms** |

O `WebDriverWait` tenta várias vezes e segue assim que encontra. Os 5 segundos são o máximo. Com o `sleep`, você sempre paga o tempo inteiro, e ele ainda falha no dia em que o servidor está mais lento.

### Cliques que enganam

| Situação | Resultado |
|---|---|
| um aviso de cookies está cobrindo o botão | falha: `ElementClickInterceptedException`, correto |
| o mesmo, com um clique por JavaScript | **passa**: uma pessoa real não conseguiria clicar |
| o botão está desligado | **passa, e nada acontece** |
| a página redesenhou o botão que você tinha guardado | falha: `StaleElementReferenceException` |

O que fazer:

- Não use um clique por JavaScript para "resolver" o primeiro caso. Feche o aviso, como uma pessoa faria.
- Depois de cada clique, **verifique o efeito**. É isso que revela o botão desligado.
- Não guarde elementos em variáveis. Guarde o endereço (`By`) e procure a cada vez.

### A página pode ter um erro, e o teste passa

Coloquei um erro de JavaScript na página. O teste que verificava só o título passou. O erro estava no console do navegador, que o Selenium consegue ler com `driver.manage().logs().get("browser")`.

### Velocidade

Abrir o primeiro navegador levou 3,3 s, e outro, 0,4 s. Em um navegador aberto, 20 visitas levaram 0,17 s. Abra um por classe e limpe os cookies entre os testes, com `driver.manage().deleteAllCookies()`.

### Escolha endereços que duram

Do melhor para o pior: o texto visível ou o `role`, um atributo só para testes (`data-testid`), o `id` e, por último, as classes do estilo, como `.btn-x1`, que mudam com o design.

## Trade-offs

- **Tenha poucos.** Regras e mensagens de erro são testadas sem um navegador (veja `test-pyramid-strategy`).
- **O Playwright é uma alternativa** que também funciona com Java e espera sozinho antes de cada ação. Para um projeto novo, compare os dois.
- **Nunca use a senha de uma pessoa real.** Crie uma conta só para os testes.

## Documentation Links

- [Selenium WebDriver: documentação oficial](https://www.selenium.dev/documentation/webdriver/) (doc)
- [Selenium Manager: gerenciamento automático de driver](https://www.selenium.dev/documentation/selenium_manager/) (doc)
- [Os modelos Page Object: documentação do Selenium](https://www.selenium.dev/documentation/test_practices/encouraged/page_object_models/) (doc)
- [JUnit in Action, 3rd Ed., Cap. 15.4-15.6, "Presentation-layer testing" (Selenium), pp. 294-309 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)

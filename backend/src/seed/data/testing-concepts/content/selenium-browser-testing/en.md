---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Selenium controls a real browser: it opens the page, types, clicks and reads. It is the test closest to the user, and also the slowest and the one that most fails without a reason. This lesson shows how to avoid these failures, with each case measured in Chrome.

## Use Cases

- Test the most important path: sign up, buy, pay.
- Correct tests that fail once in a while.
- Organize the tests of several pages.

## Deep Dive

I ran everything with Selenium 4.55 and Chrome without a window.

### The test and the page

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

The addresses of the elements stay in another class, called a **Page Object**. When the screen changes, you change only it:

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

Selenium downloads the correct driver by itself. You do not need to install `chromedriver`.

### Wait for the correct thing

In my page, the message appears 400 ms after the click:

| Way | Result | Time |
|---|---|---|
| read immediately | **fails**: `NoSuchElementException` | 5 ms |
| `Thread.sleep(3000)` | passes | 3,016 ms |
| `WebDriverWait` of 5 s | passes | **529 ms** |

`WebDriverWait` tries several times and continues as soon as it finds it. The 5 seconds are the maximum. With `sleep`, you always pay the full time, and it still fails on the day the server is slower.

### Clicks that deceive

| Situation | Result |
|---|---|
| a cookie notice is covering the button | fails: `ElementClickInterceptedException`, correct |
| the same, with a click by JavaScript | **passes**: a real person would not be able to click |
| the button is disabled | **passes, and nothing happens** |
| the page redrew the button that you had saved | fails: `StaleElementReferenceException` |

What to do:

- Do not use a click by JavaScript to "solve" the first case. Close the notice, as a person would.
- After each click, **verify the effect**. It is what reveals the disabled button.
- Do not save elements in variables. Save the address (`By`) and search each time.

### The page can have an error, and the test passes

I put a JavaScript error in the page. The test that verified only the title passed. The error was in the console of the browser, which Selenium can read with `driver.manage().logs().get("browser")`.

### Speed

Opening the first browser took 3.3 s, and another one, 0.4 s. In an open browser, 20 visits took 0.17 s. Open one per class and clean the cookies between the tests, with `driver.manage().deleteAllCookies()`.

### Choose addresses that last

From best to worst: the visible text or `role`, an attribute only for tests (`data-testid`), `id`, and last the classes of the style, such as `.btn-x1`, which change with the design.

## Trade-offs

- **Have few.** Rules and error messages are tested without a browser (see `test-pyramid-strategy`).
- **Playwright is an alternative** that also works with Java and waits by itself before each action. For a new project, compare the two.
- **Never use the password of a real person.** Create an account only for the tests.

## Documentation Links

- [Selenium WebDriver — official documentation](https://www.selenium.dev/documentation/webdriver/) — doc
- [Selenium Manager — automatic driver management](https://www.selenium.dev/documentation/selenium_manager/) — doc
- [The Page Object Models — Selenium docs](https://www.selenium.dev/documentation/test_practices/encouraged/page_object_models/) — doc
- [JUnit in Action, 3rd Ed. — Ch. 15.4–15.6, "Presentation-layer testing" (Selenium), pp. 294–309 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc

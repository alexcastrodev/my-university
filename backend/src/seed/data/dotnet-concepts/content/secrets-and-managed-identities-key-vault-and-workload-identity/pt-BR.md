---
version: 1.1
updatedAt: 2026-12-24
title: "Segredos e identidades gerenciadas: Key Vault e workload identity"
summary: "Fora do Azure, o meu contêiner ficou parado três minutos tentando descobrir quem ele era. Onde guardar senhas, do seu computador até a nuvem, e como precisar de menos delas."
---
## Objective

A senha do banco está no `appsettings.json`, e o arquivo está no Git. Quem tem o repositório tem a senha, e apagá-la depois não adianta: o histórico guarda tudo.

A boa notícia é que você não precisa mudar o código para resolver isso. Mantive a mesma linha, `builder.Configuration["Payments:ApiKey"]`, e só mudei o lugar do valor:

| Onde rodei | De onde veio o valor |
|---|---|
| Desenvolvimento | dos *user secrets*, no meu computador |
| Produção, sem mais nada | do `appsettings.json`, do repositório |
| Produção, com uma variável de ambiente | da variável |

## Use Cases

- Tirar uma senha do repositório.
- Ler senhas de um cofre, como o Azure Key Vault.
- Trocar uma senha sem parar a aplicação.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, no Linux. Não usei uma conta de verdade do Azure: imitei o endereço de tokens dele, e o resto sobre ele veio da documentação.

### No seu computador

```bash
dotnet user-secrets init
dotnet user-secrets set Payments:ApiKey my-key
```

O valor vai para um arquivo **fora** do projeto, na pasta do seu usuário. Ele não é criptografado: só evita que vá para o Git por acidente. E só funciona em desenvolvimento.

### Em produção

O mais simples é a variável de ambiente. Dois sublinhados substituem o `:`:

```bash
Payments__ApiKey=my-key dotnet MyApp.dll
```

Mas ela é fácil de ver. Quem entra no servidor a lê:

```text
$ cat /proc/<pid>/environ
Payments__ApiKey=my-key
```

Um **arquivo** é melhor, e é como o Docker e o Kubernetes entregam segredos:

```csharp
builder.Configuration.AddKeyPerFile("/run/secrets", optional: true, reloadOnChange: true);
```

Cada arquivo é um valor, e o nome é a chave: `/run/secrets/Payments__ApiKey`.

### Trocando sem reiniciar

Troquei o conteúdo do arquivo com a aplicação rodando:

| Como li | Valor depois da troca |
|---|---|
| `IOptions<T>` | o antigo, para sempre |
| `IOptionsMonitor<T>` | o novo, em 0,3 s |

Então use [`IOptionsMonitor`](configuration-and-the-options-pattern) para senhas. E troque em dois passos: crie a nova, espere todos a usarem, e só então cancele a antiga.

### O cofre

Um cofre guarda as senhas em um lugar só, diz quem leu cada uma, e guarda as versões. No Azure, é o Key Vault:

```bash
dotnet add package Azure.Identity
dotnet add package Azure.Extensions.AspNetCore.Configuration.Secrets
```

```csharp
TokenCredential credential = builder.Environment.IsDevelopment()
    ? new AzureCliCredential()
    : new ManagedIdentityCredential(ManagedIdentityId.SystemAssigned);

builder.Configuration.AddAzureKeyVault(new Uri("https://my-vault.vault.azure.net"), credential,
    new AzureKeyVaultConfigurationOptions { ReloadInterval = TimeSpan.FromMinutes(5) });
```

Os nomes lá não aceitam `:`. `Payments--ApiKey` vira `Payments:ApiKey`.

Sem o `ReloadInterval`, ele lê uma vez só, ao iniciar. E se o cofre está fora do ar nessa hora, a aplicação **não inicia**.

### E a senha do cofre?

Não existe. O Azure sabe qual máquina está pedindo, e dá um token a ela. Essa é a **identidade gerenciada**.

Imitei esse serviço e pedi o token 100 vezes: ele recebeu só **1** pedido. A biblioteca guarda o token sozinha, então não crie o seu próprio cache.

Melhor ainda: bancos como o Azure SQL aceitam essa identidade diretamente. Aí a senha do banco também some.

No Kubernetes e no GitHub Actions, a mesma ideia se chama **workload identity**: a plataforma dá um documento assinado que diz quem o programa é.

### Cuidado com o `DefaultAzureCredential`

Ele está em todos os exemplos: tenta vários jeitos de se identificar, um depois do outro, até um funcionar. Quando nenhum funciona, você espera:

| Em um contêiner fora do Azure | Tempo até o erro |
|---|---|
| `DefaultAzureCredential` | **180 s** |
| Com `AZURE_TOKEN_CREDENTIALS=dev` | 0,8 s |

Ele esperava um endereço de máquina que só existe no Azure. Em produção, escolha **um**, como no código acima.

### Nunca no log

- Não escreva um objeto de opções no log: a senha vai junto.
- O `GetDebugView()` mostra todos os valores. Nunca o publique em uma página.

## Trade-offs

- **Se uma senha foi para o Git, troque-a.** Apagá-la do arquivo não resolve.
- **O cofre é mais uma coisa que pode cair**, e deixa o início mais lento.
- **Para uma aplicação pequena em um servidor**, um arquivo que só ela consegue ler basta. Não comece pelo cofre.

## Documentation Links

- [Authenticate .NET apps to Azure services, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/azure/sdk/authentication/) (doc)
- [Credential chains in the Azure Identity library for .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/azure/sdk/authentication/credential-chains) (doc)
- [Authentication best practices with the Azure Identity library for .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/azure/sdk/authentication/best-practices) (doc)
- [What are managed identities for Azure resources, Microsoft Learn](https://learn.microsoft.com/en-us/entra/identity/managed-identities-azure-resources/overview) (doc)
- [Managed identities in App Service (REST endpoint reference), Microsoft Learn](https://learn.microsoft.com/en-us/azure/app-service/overview-managed-identity) (doc)
- [Workload identity federation, Microsoft Learn](https://learn.microsoft.com/en-us/entra/workload-id/workload-identity-federation) (doc)
- [Use Microsoft Entra Workload ID with AKS, Microsoft Learn](https://learn.microsoft.com/en-us/azure/aks/workload-identity-overview) (doc)
- [WorkloadIdentityCredential class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/azure.identity.workloadidentitycredential) (doc)
- [Azure Key Vault overview, Microsoft Learn](https://learn.microsoft.com/en-us/azure/key-vault/general/overview) (doc)
- [Soft-delete and purge protection, Microsoft Learn](https://learn.microsoft.com/en-us/azure/key-vault/general/soft-delete-overview) (doc)
- [Azure RBAC for Key Vault data plane, Microsoft Learn](https://learn.microsoft.com/en-us/azure/key-vault/general/rbac-guide) (doc)
- [AzureKeyVaultConfigurationOptions, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/azure.extensions.aspnetcore.configuration.secrets.azurekeyvaultconfigurationoptions) (doc)
- [Safe storage of app secrets in development, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/app-secrets) (doc)
- [Data redaction in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/data-redaction) (doc)
- [SecureString class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.security.securestring) (doc)
- [Lowkey Vault, GitHub](https://github.com/nagyesta/lowkey-vault) (doc)
- [Vault documentation, HashiCorp](https://developer.hashicorp.com/vault/docs) (doc)
- [OpenBao documentation, OpenBao](https://openbao.org/docs/) (doc)
- [What is AWS Secrets Manager, AWS](https://docs.aws.amazon.com/secretsmanager/latest/userguide/intro.html) (doc)
- [Secret Manager overview, Google Cloud](https://cloud.google.com/secret-manager/docs/overview) (doc)
- [Secrets, Kubernetes](https://kubernetes.io/docs/concepts/configuration/secret/) (doc)
- [External Secrets Operator](https://external-secrets.io/latest/) (doc)
- [Secrets Store CSI Driver, Kubernetes SIGs](https://secrets-store-csi-driver.sigs.k8s.io/) (doc)

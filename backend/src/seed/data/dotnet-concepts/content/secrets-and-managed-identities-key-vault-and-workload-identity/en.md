---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The database password is in `appsettings.json`, and the file is in Git. Whoever has the repository has the password, and erasing it afterwards does not help: the history keeps everything.

The good news is that you do not need to change the code to solve this. I kept the same line, `builder.Configuration["Payments:ApiKey"]`, and only changed the place of the value:

| Where I ran it | Where the value came from |
|---|---|
| Development | the *user secrets*, on my computer |
| Production, without anything else | `appsettings.json`, from the repository |
| Production, with an environment variable | the variable |

## Use Cases

- Taking a password out of the repository.
- Reading passwords from a vault, such as Azure Key Vault.
- Exchanging a password without stopping the application.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, on Linux. I did not use a real Azure account: I imitated its token address, and the rest about it came from the documentation.

### On your computer

```bash
dotnet user-secrets init
dotnet user-secrets set Payments:ApiKey my-key
```

The value goes to a file **outside** the project, in your user folder. It is not encrypted: it only prevents it from going to Git by accident. And it only works in development.

### In production

The simplest is the environment variable. Two underscores replace the `:`:

```bash
Payments__ApiKey=my-key dotnet MyApp.dll
```

But it is easy to see. Whoever enters the server reads it:

```text
$ cat /proc/<pid>/environ
Payments__ApiKey=my-key
```

A **file** is better, and it is how Docker and Kubernetes deliver secrets:

```csharp
builder.Configuration.AddKeyPerFile("/run/secrets", optional: true, reloadOnChange: true);
```

Each file is a value, and the name is the key: `/run/secrets/Payments__ApiKey`.

### Exchanging without restarting

I exchanged the content of the file with the application running:

| How I read it | Value after the exchange |
|---|---|
| `IOptions<T>` | the old one, forever |
| `IOptionsMonitor<T>` | the new one, in 0.3 s |

So use [`IOptionsMonitor`](configuration-and-the-options-pattern) for passwords. And exchange in two steps: create the new one, wait for everybody to use it, and only then cancel the old one.

### The vault

A vault keeps the passwords in one place, says who read each one, and keeps the versions. In Azure, it is the Key Vault:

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

The names there do not accept `:`. `Payments--ApiKey` becomes `Payments:ApiKey`.

Without the `ReloadInterval`, it reads only once, when starting. And if the vault is down at that moment, the application **does not start**.

### And the password of the vault?

There is none. Azure knows which machine is asking, and gives it a token. This is the **managed identity**.

I imitated this service and asked for the token 100 times: it received only **1** request. The library keeps the token by itself, so do not create your own cache.

Even better: databases such as Azure SQL accept this identity directly. Then the database password also disappears.

In Kubernetes and in GitHub Actions, the same idea is called **workload identity**: the platform gives a signed document that says who the program is.

### Careful with `DefaultAzureCredential`

It is in all the examples: it tries several ways of identifying itself, one after another, until one works. When none works, you wait:

| In a container outside Azure | Time until the error |
|---|---|
| `DefaultAzureCredential` | **180 s** |
| With `AZURE_TOKEN_CREDENTIALS=dev` | 0.8 s |

It was waiting for a machine address that only exists in Azure. In production, choose **one**, as in the code above.

### Never in the log

- Do not write an options object to the log: the password goes with it.
- `GetDebugView()` shows all the values. Never publish it on a page.

## Trade-offs

- **If a password went to Git, exchange it.** Erasing it from the file does not solve it.
- **The vault is one more thing that can go down**, and it slows down the start.
- **For a small application on one server**, a file that only it can read is enough. Do not begin with the vault.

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

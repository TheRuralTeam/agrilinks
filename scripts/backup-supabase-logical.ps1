[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$bash = Get-Command bash -ErrorAction SilentlyContinue

if (-not $bash) {
    throw "Bash não encontrado. Instale Git for Windows (Git Bash) ou disponibilize bash.exe no PATH."
}

# Support both a globally installed CLI and the repository-local npm installation.
$localBin = Join-Path $repoRoot "node_modules\.bin"
if (Test-Path $localBin) {
    $env:PATH = "$localBin;$env:PATH"
}

$supabase = Get-Command supabase -ErrorAction SilentlyContinue
if (-not $supabase) {
    $npx = Get-Command npx -ErrorAction SilentlyContinue
    if ($npx) {
        Push-Location $repoRoot
        try {
            & $npx.Source --no-install supabase --version *> $null
            if ($LASTEXITCODE -eq 0) {
                $env:PATH = "$localBin;$env:PATH"
                $supabase = Get-Command supabase -ErrorAction SilentlyContinue
            }
        }
        finally {
            Pop-Location
        }
    }
}
if (-not $supabase) {
    throw "Supabase CLI não encontrado. Instala-o no repositório com: npm install --save-dev supabase"
}

$docker = Get-Command docker -ErrorAction SilentlyContinue
if (-not $docker) {
    throw "Docker CLI não encontrado. Instale e inicie Docker Desktop antes do backup."
}

# Fail before requesting database credentials if the Docker daemon is unavailable.
$dockerInfo = & $docker.Source info --format '{{.ServerVersion}}' 2>&1
if ($LASTEXITCODE -ne 0) {
    throw "Docker Desktop não está pronto ou o daemon não está acessível. Abre Docker Desktop, aguarda o motor Linux ficar activo e confirma com: docker info"
}

$secureConnectionString = Read-Host "Connection string do Supabase AgriLink" -AsSecureString
if ($secureConnectionString.Length -eq 0) {
    throw "A connection string não pode estar vazia."
}

$bstr = [IntPtr]::Zero
try {
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureConnectionString)
    $plainConnectionString = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    $env:SUPABASE_DB_URL = $plainConnectionString

    Push-Location $repoRoot
    try {
        & $bash.Source "./scripts/backup-supabase-logical.sh"
        if ($LASTEXITCODE -ne 0) {
            throw "O script de backup terminou com código $LASTEXITCODE. Consulta a mensagem acima; não consideres o backup válido."
        }
    }
    finally {
        Pop-Location
    }
}
finally {
    Remove-Item Env:\SUPABASE_DB_URL -ErrorAction SilentlyContinue
    $plainConnectionString = $null
    if ($bstr -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
    $secureConnectionString.Dispose()
}

[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$bash = Get-Command bash -ErrorAction SilentlyContinue

if (-not $bash) {
    throw "Bash não encontrado. Instale Git for Windows (Git Bash) ou disponibilize bash.exe no PATH."
}

$supabase = Get-Command supabase -ErrorAction SilentlyContinue
if (-not $supabase) {
    throw "Supabase CLI não encontrado no PATH do Windows."
}

$docker = Get-Command docker -ErrorAction SilentlyContinue
if (-not $docker) {
    throw "Docker CLI não encontrado. Instale/inicie Docker Desktop antes do backup."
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

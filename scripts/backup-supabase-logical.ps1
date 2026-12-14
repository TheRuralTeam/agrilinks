[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot

# Resolver Git Bash e cygpath a partir da instalação real do Git for Windows.
# Não usar o primeiro "bash" do PATH: WindowsApps pode apontar para WSL.
$gitCommand = Get-Command git.exe -ErrorAction SilentlyContinue
$gitRoot = $null
if ($gitCommand -and $gitCommand.Source) {
    $gitCmdDirectory = Split-Path -Parent $gitCommand.Source
    if ((Split-Path -Leaf $gitCmdDirectory) -ieq "cmd") {
        $gitRoot = Split-Path -Parent $gitCmdDirectory
    }
}

$bashPath = $null
$cygpathPath = $null
if ($gitRoot) {
    $bashCandidates = @(
        (Join-Path $gitRoot "bin\bash.exe"),
        (Join-Path $gitRoot "usr\bin\bash.exe")
    )
    foreach ($candidate in $bashCandidates) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            $bashPath = $candidate
            break
        }
    }

    $candidateCygpath = Join-Path $gitRoot "usr\bin\cygpath.exe"
    if (Test-Path -LiteralPath $candidateCygpath -PathType Leaf) {
        $cygpathPath = $candidateCygpath
    }
}

if (-not $bashPath) {
    throw "Git Bash não encontrado na instalação associada ao git.exe. Confirma a instalação do Git for Windows."
}
if (-not $cygpathPath) {
    throw "cygpath.exe não encontrado na instalação Git identificada: $gitRoot"
}
# O Supabase CLI instalado localmente pelo npm fica disponível ao Bash filho.
$localBin = Join-Path $repoRoot "node_modules\.bin"
if (Test-Path $localBin) {
    $env:PATH = "$localBin;$env:PATH"
}

# Git Bash/MSYS pode não herdar correctamente o directório do Node.js do
# PATH do Windows. Passamos o directório explicitamente; o Bash converte-o
# com cygpath antes de executar o Supabase CLI.
$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
    $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
}
if (-not $nodeCommand) {
    throw "Node.js não encontrado no Windows. Confirma: node --version"
}
$previousNodeDir = $env:AGRILINK_NODE_DIR
$env:AGRILINK_NODE_DIR = Split-Path -Parent $nodeCommand.Source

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
& $docker.Source info --format '{{.ServerVersion}}' *> $null
if ($LASTEXITCODE -ne 0) {
    throw "Docker Desktop não está pronto ou o daemon não está acessível. Confirma com: docker info"
}

# Git for Windows pode materializar scripts Bash com CRLF. Cria uma cópia
# temporária LF em vez de modificar o ficheiro versionado no working tree.
$bashScript = Join-Path $PSScriptRoot "backup-supabase-logical.sh"
$scriptText = [System.IO.File]::ReadAllText($bashScript)
$lfText = $scriptText -replace "`r`n?", "`n"

# Evitar caminhos temporários dentro do perfil do utilizador: podem conter
# caracteres acentuados que atravessam incorrectamente a fronteira Win32/MSYS.
$tempDirectory = Join-Path $env:SystemRoot "Temp"
if (-not (Test-Path -LiteralPath $tempDirectory -PathType Container)) {
    throw "Directório temporário do Windows não encontrado: $tempDirectory"
}
$tempBase = Join-Path $tempDirectory ("agrilink-backup-" + [Guid]::NewGuid().ToString("N") + ".sh")
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($tempBase, $lfText, $utf8NoBom)

# Converter explicitamente o caminho temporário Windows para POSIX.
# Não confiar na conversão automática de argumentos do runtime MSYS: em
# caminhos com espaços/caracteres acentuados o Bash pode receber C:\\... literal.
$tempPosix = & $cygpathPath -u $tempBase
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($tempPosix)) {
    Remove-Item $tempBase -Force -ErrorAction SilentlyContinue
    throw "Não foi possível converter o caminho temporário para POSIX."
}

# A credencial é pedida dentro do Bash para evitar problemas de herança de
# variáveis entre Windows PowerShell e Git Bash. A entrada é oculta.
Push-Location $repoRoot
try {
    & $bashPath --noprofile --norc $tempPosix
    $exitCode = $LASTEXITCODE
    if ($exitCode -ne 0) {
        throw "O script de backup terminou com código $exitCode. Não consideres o backup válido."
    }
}
finally {
    Pop-Location
    if (Test-Path $tempBase) {
        Remove-Item $tempBase -Force -ErrorAction SilentlyContinue
    }
    if ($null -eq $previousNodeDir) {
        Remove-Item Env:AGRILINK_NODE_DIR -ErrorAction SilentlyContinue
    }
    else {
        $env:AGRILINK_NODE_DIR = $previousNodeDir
    }
}

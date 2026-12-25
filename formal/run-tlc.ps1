[CmdletBinding()]
param(
    [string]$ToolsJar = 'D:\个人项目\缓存\tla2tools.jar'
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $ToolsJar -PathType Leaf)) {
    throw "TLA+ tools jar not found: $ToolsJar"
}

$oldJavaOptions = $env:JAVA_TOOL_OPTIONS
$oldConsoleEncoding = [Console]::OutputEncoding
$oldOutputEncoding = $OutputEncoding
try {
    # Keep the Chinese workspace path readable in the captured TLC output.
    $env:JAVA_TOOL_OPTIONS = '-Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8'
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    Push-Location -LiteralPath $PSScriptRoot
    try {
        & java -XX:+UseParallelGC -jar $ToolsJar -workers auto -config MissionSA.cfg MissionSA.tla *> tlc.log
        $code = $LASTEXITCODE
    }
    finally {
        Pop-Location
    }
    if ($code -ne 0) {
        throw "TLC exited with code $code; see $PSScriptRoot\tlc.log"
    }
    Write-Output "TLC passed; output overwritten at $PSScriptRoot\tlc.log"
}
finally {
    $env:JAVA_TOOL_OPTIONS = $oldJavaOptions
    [Console]::OutputEncoding = $oldConsoleEncoding
    $OutputEncoding = $oldOutputEncoding
}

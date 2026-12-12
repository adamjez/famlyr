param(
    [string] $ApiBaseUrl = "https://localhost:7099",
    [string] $WebBaseUrl = "https://localhost:3001",
    [string] $TreeName = "Testovací strom 10 000 osob"
)

$ErrorActionPreference = "Stop"
$personCount = 10000
$relationshipCount = $personCount - 1
$apiUrl = $ApiBaseUrl.TrimEnd("/")
$webUrl = $WebBaseUrl.TrimEnd("/")

$treeList = Invoke-RestMethod -Uri "$apiUrl/api/trees" -TimeoutSec 30
$matches = @($treeList.trees | Where-Object { $_.name -eq $TreeName })

if ($matches.Count -gt 1) {
    throw "More than one tree is named '$TreeName'. Rename or remove duplicates before continuing."
}

if ($matches.Count -eq 1) {
    $treeId = $matches[0].id
    $existingTree = Invoke-RestMethod -Uri "$apiUrl/api/trees/$treeId" -TimeoutSec 120

    if ($existingTree.persons.Count -ne $personCount -or $existingTree.relationships.Count -ne $relationshipCount) {
        throw "Tree '$TreeName' already exists with $($existingTree.persons.Count) persons and $($existingTree.relationships.Count) relationships; expected $personCount and $relationshipCount."
    }

    Write-Output "Reusing existing test tree: $treeId"
    Write-Output "Persons: $($existingTree.persons.Count); relationships: $($existingTree.relationships.Count)"
    Write-Output "Tree URL: $webUrl/tree/$treeId"
    return
}

$persons = [System.Collections.Generic.List[object]]::new($personCount)
$relationships = [System.Collections.Generic.List[object]]::new($relationshipCount)

for ($index = 0; $index -lt $personCount; $index++) {
    $tempId = "person-$index"
    $persons.Add(@{
        tempId = $tempId
        firstName = "Person $index"
        lastName = $tempId
        gender = "Male"
    })
}

for ($index = 1; $index -lt $personCount; $index++) {
    $parentIndex = [math]::Floor(($index - 1) / 4)
    $relationships.Add(@{
        type = "Parent"
        parentTempId = "person-$parentIndex"
        childTempId = "person-$index"
    })
}

$request = @{
    version = "1.0"
    metadata = @{
        source = "Famlyr layout stability 10k test generator"
        notes = "Generated to match the 4-ary tree structure in layoutStability.test.ts."
    }
    tree = @{
        name = $TreeName
        description = "Generated 10,000-person tree for testing layout stability."
    }
    persons = $persons
    relationships = $relationships
}

$body = ConvertTo-Json -InputObject $request -Depth 6 -Compress
$result = Invoke-RestMethod `
    -Uri "$apiUrl/api/trees/import" `
    -Method Post `
    -ContentType "application/json; charset=utf-8" `
    -Body $body `
    -TimeoutSec 300

if (-not $result.success -or $result.summary.personsCreated -ne $personCount -or $result.summary.relationshipsCreated -ne $relationshipCount) {
    throw "Import did not create the expected tree. API response: $(ConvertTo-Json -InputObject $result -Depth 4 -Compress)"
}

$treeId = $result.treeId
$importedTree = Invoke-RestMethod -Uri "$apiUrl/api/trees/$treeId" -TimeoutSec 120

if ($importedTree.persons.Count -ne $personCount -or $importedTree.relationships.Count -ne $relationshipCount) {
    throw "Import response succeeded, but verification found $($importedTree.persons.Count) persons and $($importedTree.relationships.Count) relationships."
}

Write-Output "Imported and verified test tree: $treeId"
Write-Output "Persons: $($importedTree.persons.Count); relationships: $($importedTree.relationships.Count)"
Write-Output "Tree URL: $webUrl/tree/$treeId"

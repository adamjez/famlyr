namespace Famlyr.Api.Models;

public class TreeRootViewModel
{
    public required Guid Id { get; init; }
    public required Guid RootPersonId { get; init; }
    public required string Name { get; init; }
    public required DateTime CreatedAt { get; init; }
}

public class CreateTreeRootViewRequest
{
    public required Guid RootPersonId { get; init; }
    public required string Name { get; init; }
}

public class UpdateTreeRootViewRequest
{
    public required string Name { get; init; }
}

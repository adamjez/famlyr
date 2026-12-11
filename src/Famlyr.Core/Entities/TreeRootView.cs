namespace Famlyr.Core.Entities;

public class TreeRootView
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public required Guid FamilyTreeId { get; set; }
    public required Guid RootPersonId { get; set; }
    public required string Name { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

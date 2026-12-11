using Famlyr.Core.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Famlyr.Infrastructure.Data.Configurations;

public class TreeRootViewConfiguration : IEntityTypeConfiguration<TreeRootView>
{
    public void Configure(EntityTypeBuilder<TreeRootView> builder)
    {
        builder.HasKey(view => view.Id);

        builder.Property(view => view.Name)
            .IsRequired()
            .HasMaxLength(100);

        builder.Property(view => view.FamilyTreeId)
            .IsRequired();

        builder.Property(view => view.RootPersonId)
            .IsRequired();

        builder.Property(view => view.CreatedAt)
            .IsRequired();

        builder.HasIndex(view => new { view.FamilyTreeId, view.CreatedAt });

        builder.HasOne<FamilyTree>()
            .WithMany()
            .HasForeignKey(view => view.FamilyTreeId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne<Person>()
            .WithMany()
            .HasForeignKey(view => view.RootPersonId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Famlyr.Infrastructure.Migrations;

/// <inheritdoc />
public partial class AddPersonSearchTrigramIndexes : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("CREATE EXTENSION IF NOT EXISTS pg_trgm;");
        migrationBuilder.Sql(
            """CREATE INDEX "IX_Persons_FirstName_Trigram" ON "Persons" USING gin ((COALESCE("FirstName", '')) gin_trgm_ops);""");
        migrationBuilder.Sql(
            """CREATE INDEX "IX_Persons_LastName_Trigram" ON "Persons" USING gin ((COALESCE("LastName", '')) gin_trgm_ops);""");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""DROP INDEX "IX_Persons_FirstName_Trigram";""");
        migrationBuilder.Sql("""DROP INDEX "IX_Persons_LastName_Trigram";""");
    }
}

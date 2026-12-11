using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Famlyr.Infrastructure.Migrations;

/// <inheritdoc />
public partial class AddNamedRootViews : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "TreeRootViews",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                FamilyTreeId = table.Column<Guid>(type: "uuid", nullable: false),
                RootPersonId = table.Column<Guid>(type: "uuid", nullable: false),
                Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_TreeRootViews", x => x.Id);
                table.ForeignKey(
                    name: "FK_TreeRootViews_FamilyTrees_FamilyTreeId",
                    column: x => x.FamilyTreeId,
                    principalTable: "FamilyTrees",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_TreeRootViews_Persons_RootPersonId",
                    column: x => x.RootPersonId,
                    principalTable: "Persons",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_TreeRootViews_FamilyTreeId_CreatedAt",
            table: "TreeRootViews",
            columns: ["FamilyTreeId", "CreatedAt"]);

        migrationBuilder.CreateIndex(
            name: "IX_TreeRootViews_RootPersonId",
            table: "TreeRootViews",
            column: "RootPersonId");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "TreeRootViews");
    }
}

using Famlyr.Api.Models;
using Famlyr.Core.Entities;
using Famlyr.Infrastructure.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Famlyr.Api.Controllers;

[ApiController]
[Route("api/trees/{treeId:guid}/root-views")]
public class TreeRootViewController(FamlyrDbContext context) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<TreeRootViewModel>>> GetRootViews(Guid treeId)
    {
        if (!await context.FamilyTrees.AnyAsync(tree => tree.Id == treeId))
        {
            return NotFound(new ErrorResponse { Code = "TREE_NOT_FOUND", Message = "Family tree not found" });
        }

        var rootViews = await context.Set<TreeRootView>()
            .Where(view => view.FamilyTreeId == treeId)
            .OrderBy(view => view.CreatedAt)
            .ThenBy(view => view.Id)
            .Select(view => new TreeRootViewModel
            {
                Id = view.Id,
                RootPersonId = view.RootPersonId,
                Name = view.Name,
                CreatedAt = view.CreatedAt
            })
            .ToListAsync();

        return Ok(rootViews);
    }

    [HttpPost]
    public async Task<ActionResult<TreeRootViewModel>> CreateRootView(
        Guid treeId,
        [FromBody] CreateTreeRootViewRequest request)
    {
        var name = request.Name?.Trim();
        if (string.IsNullOrWhiteSpace(name))
        {
            return BadRequest(new ErrorResponse { Code = "NAME_REQUIRED", Message = "Name is required" });
        }

        if (name.Length > 100)
        {
            return BadRequest(new ErrorResponse { Code = "NAME_TOO_LONG", Message = "Name must not exceed 100 characters" });
        }

        var rootPersonExists = await context.Persons
            .AnyAsync(person => person.Id == request.RootPersonId && person.FamilyTreeId == treeId);

        if (!rootPersonExists)
        {
            var treeExists = await context.FamilyTrees.AnyAsync(tree => tree.Id == treeId);
            return treeExists
                ? NotFound(new ErrorResponse { Code = "PERSON_NOT_FOUND", Message = "Person not found in this family tree" })
                : NotFound(new ErrorResponse { Code = "TREE_NOT_FOUND", Message = "Family tree not found" });
        }

        var rootView = new TreeRootView
        {
            FamilyTreeId = treeId,
            RootPersonId = request.RootPersonId,
            Name = name
        };

        context.Add(rootView);
        await context.SaveChangesAsync();

        var model = new TreeRootViewModel
        {
            Id = rootView.Id,
            RootPersonId = rootView.RootPersonId,
            Name = rootView.Name,
            CreatedAt = rootView.CreatedAt
        };

        return CreatedAtAction(nameof(GetRootViews), new { treeId }, model);
    }

    [HttpPut("{rootViewId:guid}")]
    public async Task<ActionResult<TreeRootViewModel>> UpdateRootView(
        Guid treeId,
        Guid rootViewId,
        [FromBody] UpdateTreeRootViewRequest request)
    {
        var name = request.Name?.Trim();
        if (string.IsNullOrWhiteSpace(name))
        {
            return BadRequest(new ErrorResponse { Code = "NAME_REQUIRED", Message = "Name is required" });
        }

        if (name.Length > 100)
        {
            return BadRequest(new ErrorResponse { Code = "NAME_TOO_LONG", Message = "Name must not exceed 100 characters" });
        }

        var rootView = await context.Set<TreeRootView>()
            .FirstOrDefaultAsync(view => view.Id == rootViewId && view.FamilyTreeId == treeId);

        if (rootView is null)
        {
            return NotFound(new ErrorResponse { Code = "ROOT_VIEW_NOT_FOUND", Message = "Root view not found" });
        }

        rootView.Name = name;
        await context.SaveChangesAsync();

        return Ok(new TreeRootViewModel
        {
            Id = rootView.Id,
            RootPersonId = rootView.RootPersonId,
            Name = rootView.Name,
            CreatedAt = rootView.CreatedAt
        });
    }

    [HttpDelete("{rootViewId:guid}")]
    public async Task<IActionResult> DeleteRootView(Guid treeId, Guid rootViewId)
    {
        var rootView = await context.Set<TreeRootView>()
            .FirstOrDefaultAsync(view => view.Id == rootViewId && view.FamilyTreeId == treeId);

        if (rootView is null)
        {
            return NotFound(new ErrorResponse { Code = "ROOT_VIEW_NOT_FOUND", Message = "Root view not found" });
        }

        context.Remove(rootView);
        await context.SaveChangesAsync();

        return NoContent();
    }
}

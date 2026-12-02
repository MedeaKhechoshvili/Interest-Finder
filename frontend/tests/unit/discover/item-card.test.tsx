import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import ItemCard from "@/components/item-card";
import { makeItem } from "./fixtures";

vi.mock("next/link", function () {
  return {
    default: function Link(props: React.ComponentProps<"a">) {
      return <a {...props} />;
    },
  };
});

describe("item card", function () {
  it("links the title to the detail page", function () {
    render(<ItemCard item={makeItem()} />);
    expect(screen.getByRole("link", { name: "Fight Club" })).toHaveAttribute(
      "href",
      "/items/movies/550",
    );
  });

  it("shows the category, year, rating scale, and description", function () {
    render(<ItemCard item={makeItem()} />);
    expect(screen.getByText("Movies")).toBeInTheDocument();
    expect(screen.getByText("1999")).toBeInTheDocument();
    expect(screen.getByText("8.4/10 on TMDB")).toBeInTheDocument();
    expect(
      screen.getByText("An insomniac and a soap salesman."),
    ).toBeInTheDocument();
  });

  it("renders descriptions as plain text", function () {
    const { container } = render(
      <ItemCard item={makeItem({ description: "<b>bold</b>" })} />,
    );
    expect(screen.getByText("<b>bold</b>")).toBeInTheDocument();
    expect(container.querySelector("b")).toBeNull();
  });

  it("shows the image when there is one", function () {
    const { container } = render(<ItemCard item={makeItem()} />);
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "https://image.tmdb.org/t/p/w500/poster.jpg",
    );
    expect(screen.queryByTestId("image-placeholder")).toBeNull();
  });

  it("shows a placeholder when there is no image", function () {
    render(<ItemCard item={makeItem({ image_url: null })} />);
    expect(screen.getByText("No image available")).toBeInTheDocument();
  });

  it("switches to the placeholder when the image fails to load", function () {
    const { container } = render(<ItemCard item={makeItem()} />);
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("No image available")).toBeInTheDocument();
  });

  it("leaves out empty fields", function () {
    render(
      <ItemCard
        item={makeItem({
          description: null,
          source_rating: null,
          year_or_date: null,
        })}
      />,
    );
    expect(screen.queryByText(/on TMDB/)).toBeNull();
    expect(screen.queryByText("1999")).toBeNull();
  });

  it("renders extra controls such as a save button", function () {
    render(<ItemCard item={makeItem()} actions={<button>Save</button>} />);
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("loads the first images eagerly and later ones lazily", function () {
    const { container, rerender } = render(
      <ItemCard item={makeItem()} eagerImage />,
    );
    expect(container.querySelector("img")).toHaveAttribute("loading", "eager");
    rerender(<ItemCard item={makeItem()} />);
    expect(container.querySelector("img")).toHaveAttribute("loading", "lazy");
  });

  it("uses the same image frame for every category, with or without an image", function () {
    const categories = ["movies", "books", "music", "attractions"] as const;

    for (const category of categories) {
      for (const imageUrl of ["https://example.com/image.jpg", null]) {
        const { container, unmount } = render(
          <ItemCard item={makeItem({ category: category, image_url: imageUrl })} />,
        );
        const frame = container.querySelector(".item-card-image");

        expect(frame).toHaveAttribute("data-category", category);
        expect(frame?.querySelector(imageUrl ? "img" : ".item-card-placeholder")).not.toBeNull();
        unmount();
      }
    }
  });

  it("puts the category beside the title instead of over the artwork", function () {
    const { container } = render(<ItemCard item={makeItem()} />);
    const label = screen.getByText("Movies");

    expect(label).toHaveClass("item-card-category");
    expect(label.closest(".item-card-body")).not.toBeNull();
    expect(container.querySelector(".item-card-image")).not.toHaveTextContent("Movies");
  });

  function loadImage(image: HTMLImageElement, width: number, height: number) {
    Object.defineProperty(image, "naturalWidth", { value: width, configurable: true });
    Object.defineProperty(image, "naturalHeight", { value: height, configurable: true });
    fireEvent.load(image);
  }

  it("records the artwork shape once the image loads", function () {
    const { container } = render(<ItemCard item={makeItem()} />);
    const frame = container.querySelector(".item-card-image") as HTMLElement;

    expect(frame).toHaveAttribute("data-shape", "loading");

    loadImage(container.querySelector("img") as HTMLImageElement, 260, 376);
    expect(frame).toHaveAttribute("data-shape", "portrait");
    expect(frame.style.getPropertyValue("--image-ratio")).toBe(String(260 / 376));

    loadImage(container.querySelector("img") as HTMLImageElement, 316, 316);
    expect(frame).toHaveAttribute("data-shape", "square");

    loadImage(container.querySelector("img") as HTMLImageElement, 500, 229);
    expect(frame).toHaveAttribute("data-shape", "landscape");
    expect(frame.style.getPropertyValue("--frame-ratio")).toBe(String(3 / 2));
  });

  it("adds a soft backdrop only behind tall attraction photos", function () {
    const { container, unmount } = render(
      <ItemCard item={makeItem({ category: "attractions" })} />,
    );

    loadImage(container.querySelector("img") as HTMLImageElement, 420, 700);
    const backdrop = container.querySelector(".item-card-backdrop");
    expect(backdrop).toHaveAttribute("alt", "");
    expect(container.querySelectorAll("img")).toHaveLength(2);
    unmount();

    const movie = render(<ItemCard item={makeItem()} />);
    loadImage(movie.container.querySelector("img") as HTMLImageElement, 260, 376);
    expect(movie.container.querySelector(".item-card-backdrop")).toBeNull();
  });

  it("marks the frame when there is no image", function () {
    const { container } = render(<ItemCard item={makeItem({ image_url: null })} />);
    expect(container.querySelector(".item-card-image")).toHaveAttribute("data-shape", "none");
  });
});

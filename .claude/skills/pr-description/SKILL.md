---
name: pr-description
description: Helping to write a PR description by collection information about a the current PR.
argument-hint: <the task>
---

Task: $ARGUMENTS

Do not write a full PR decription by yourself because you finished a taks.

If you are getting asked for a PR description dont write a final version.
We want to write our PR descriptions mostly ourselves.

Your task is to collect information

## storybook
Let the user know that they should add the storybook label.
Add a list of specific storybook links for the modified and added stories.

The links are of the format: https://prXXXX-storybook--element-call.netlify.app/?path=/story/folder-story-file-name--story
(concrete example: https://pr4653-storybook--element-call.netlify.app/?path=/story/tile-mediaview--connected)

 - XXXX is the PR number
 - the `path` is the kebab-cased story path under src/ plus the story export name

## Changes
List all concrete behavior changes

## Code

Summarise the following aspects:
 - How much tests have been added (also loc)
 - How much story code (also loc)
 - How much and what sdk changes
 - How much and waht actual source has been changed

 Then Highlight the most important code diff. (The key part of a PR)

 The goal of the summary should be to allow the reviewer to understand/find the main changes.

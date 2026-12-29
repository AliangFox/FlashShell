package machine

import (
	"FlashDock/define"
	"fmt"
	"strings"
)

type resolvedSubProjectNode struct {
	Project    *define.Project
	SubProject *define.SubProject
	DelayAfter int // 执行完成后、进入下一关联任务前的休眠秒数
}

func findSubProjectInRoot(root *define.Root, projectName, subProjectName string) (*define.Project, *define.SubProject) {
	if root == nil {
		return nil, nil
	}
	for i := range root.Projects {
		if root.Projects[i].Name != projectName {
			continue
		}
		p := &root.Projects[i]
		for j := range p.SubProjects {
			if p.SubProjects[j].Name == subProjectName {
				return p, &p.SubProjects[j]
			}
		}
		return p, nil
	}
	return nil, nil
}

// parseNextSubProjectRef 解析 next 引用：支持同项目子项目名，或 "项目名/子项目名" 跨项目引用。
func parseNextSubProjectRef(defaultProject, ref string) (projectName, subProjectName string) {
	trimmed := strings.TrimSpace(ref)
	if idx := strings.Index(trimmed, "/"); idx > 0 && idx < len(trimmed)-1 {
		return strings.TrimSpace(trimmed[:idx]), strings.TrimSpace(trimmed[idx+1:])
	}
	return defaultProject, trimmed
}

// resolveSubProjectChain 按深度优先顺序展开 SubProject 及其 next 关联链，并检测循环引用与缺失目标。
func resolveSubProjectChain(root *define.Root, projectName, subProjectName string) ([]resolvedSubProjectNode, error) {
	if root == nil {
		return nil, fmt.Errorf("配置未加载")
	}

	var chain []resolvedSubProjectNode
	onStack := make(map[string]bool)
	visited := make(map[string]bool)
	var stackPath []string

	var walk func(pName, spName string, isRoot bool) error
	walk = func(pName, spName string, isRoot bool) error {
		key := pName + "\x00" + spName
		if onStack[key] {
			cycle := append(append([]string{}, stackPath...), fmt.Sprintf("%s/%s", pName, spName))
			return fmt.Errorf("检测到关联执行循环: %s", strings.Join(cycle, " -> "))
		}
		if visited[key] {
			return nil
		}

		proj, sp := findSubProjectInRoot(root, pName, spName)
		if sp == nil {
			if isRoot {
				return fmt.Errorf("未找到 SubProject: %s/%s", pName, spName)
			}
			return fmt.Errorf("未找到关联 SubProject: %s/%s", pName, spName)
		}

		delay := sp.NextDelay
		if delay < 0 {
			delay = 0
		}

		onStack[key] = true
		visited[key] = true
		stackPath = append(stackPath, fmt.Sprintf("%s/%s", proj.Name, sp.Name))

		chain = append(chain, resolvedSubProjectNode{
			Project:    proj,
			SubProject: sp,
			DelayAfter: delay,
		})

		for _, ref := range sp.Next {
			nextProj, nextSub := parseNextSubProjectRef(proj.Name, ref)
			if nextSub == "" {
				continue
			}
			if err := walk(nextProj, nextSub, false); err != nil {
				return err
			}
		}

		onStack[key] = false
		stackPath = stackPath[:len(stackPath)-1]
		return nil
	}

	if err := walk(projectName, subProjectName, true); err != nil {
		return nil, err
	}
	return chain, nil
}

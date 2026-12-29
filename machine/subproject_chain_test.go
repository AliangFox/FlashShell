package machine

import (
	"FlashDock/define"
	"strings"
	"testing"
)

func TestResolveSubProjectChainLinearAndDelay(t *testing.T) {
	root := &define.Root{
		Projects: []define.Project{
			{
				Name: "XYJ-PROD",
				SubProjects: []define.SubProject{
					{Name: "发布正式【merchant2】", Next: define.StringList{"发布正式【merchant】"}, NextDelay: 15},
					{Name: "发布正式【merchant】"},
				},
			},
		},
	}

	chain, err := resolveSubProjectChain(root, "XYJ-PROD", "发布正式【merchant2】")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(chain) != 2 {
		t.Fatalf("expected 2 nodes, got %d", len(chain))
	}
	if chain[0].SubProject.Name != "发布正式【merchant2】" || chain[0].DelayAfter != 15 {
		t.Fatalf("unexpected first node: %+v", chain[0])
	}
	if chain[1].SubProject.Name != "发布正式【merchant】" || chain[1].DelayAfter != 0 {
		t.Fatalf("unexpected second node: %+v", chain[1])
	}
}

func TestResolveSubProjectChainCrossProject(t *testing.T) {
	root := &define.Root{
		Projects: []define.Project{
			{
				Name: "A",
				SubProjects: []define.SubProject{
					{Name: "s1", Next: define.StringList{"B/s2"}, NextDelay: 5},
				},
			},
			{
				Name: "B",
				SubProjects: []define.SubProject{
					{Name: "s2"},
				},
			},
		},
	}

	chain, err := resolveSubProjectChain(root, "A", "s1")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(chain) != 2 || chain[1].Project.Name != "B" || chain[1].SubProject.Name != "s2" {
		t.Fatalf("unexpected cross-project chain: %+v", chain)
	}
}

func TestResolveSubProjectChainDetectsCycle(t *testing.T) {
	root := &define.Root{
		Projects: []define.Project{
			{
				Name: "P",
				SubProjects: []define.SubProject{
					{Name: "a", Next: define.StringList{"b"}},
					{Name: "b", Next: define.StringList{"a"}},
				},
			},
		},
	}

	_, err := resolveSubProjectChain(root, "P", "a")
	if err == nil || !strings.Contains(err.Error(), "循环") {
		t.Fatalf("expected cycle error, got: %v", err)
	}
}

func TestResolveSubProjectChainMissingTarget(t *testing.T) {
	root := &define.Root{
		Projects: []define.Project{
			{
				Name: "P",
				SubProjects: []define.SubProject{
					{Name: "a", Next: define.StringList{"not-exist"}},
				},
			},
		},
	}

	_, err := resolveSubProjectChain(root, "P", "a")
	if err == nil || !strings.Contains(err.Error(), "未找到关联 SubProject") {
		t.Fatalf("expected missing target error, got: %v", err)
	}
}

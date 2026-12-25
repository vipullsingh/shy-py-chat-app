package community

// permission is one row of the PRD K5 "Members and roles" table.
type permission string

const (
	permChat                permission = "chat"                  // Chat and post topics
	permStartRoomMembers    permission = "start_room_members"    // Start a room when the club lets all members
	permStartRoomAdmins     permission = "start_room_admins"     // Start a room when the club lets admins
	permStartRoomLeader     permission = "start_room_leader"     // Start a room when only the leader may
	permEndAnyRoom          permission = "end_any_room"          // End any room, pause new rooms
	permApproveJoins        permission = "approve_joins"         // Approve join requests
	permModerate            permission = "moderate"              // Delete messages, mute or ban members
	permRemoveRoomModerator permission = "remove_room_moderator" // Remove room moderator rights
	permManageAdmins        permission = "manage_admins"         // Add or remove admins
	permEditClub            permission = "edit_club"             // Edit club details and access
	permTransferDelete      permission = "transfer_delete"       // Transfer or delete the club
)

var roleRank = map[string]int{"member": 1, "admin": 2, "leader": 3}

// minRank is the lowest role that holds each permission.
var minRank = map[permission]int{
	permChat:                1,
	permStartRoomMembers:    1,
	permStartRoomAdmins:     2,
	permStartRoomLeader:     3,
	permEndAnyRoom:          2,
	permApproveJoins:        2,
	permModerate:            2,
	permRemoveRoomModerator: 2,
	permManageAdmins:        3,
	permEditClub:            3,
	permTransferDelete:      3,
}

// can is the single authority for club permissions. role is "" for non-members.
func can(role string, p permission) bool {
	r, ok := roleRank[role]
	need, known := minRank[p]
	return ok && known && r >= need
}

// startRoomPerm maps the club's "who can start rooms" setting to a permission.
func startRoomPerm(roomStarters string) permission {
	switch roomStarters {
	case "members":
		return permStartRoomMembers
	case "admins":
		return permStartRoomAdmins
	default:
		return permStartRoomLeader
	}
}

// outranks reports whether actor may moderate target (admins cannot act on
// other admins or the leader; nobody acts on the leader).
func outranks(actorRole, targetRole string) bool { return roleRank[actorRole] > roleRank[targetRole] }
